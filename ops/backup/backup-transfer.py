"""Transfer a custom PostgreSQL archive without buffering it on disk."""
import hashlib
import os
import subprocess
import sys
import time


def transfer(source, destination, before_close=None):
    checksum = hashlib.sha256()
    size = 0
    while chunk := source.read(1024 * 1024):
        destination.write(chunk)
        checksum.update(chunk)
        size += len(chunk)
    if before_close is not None:
        before_close()
    destination.close()
    return checksum.hexdigest(), size


class DumpError(RuntimeError):
    pass


def upload(uri, options, run_id):
    aws_env = dict(os.environ, AWS_RETRY_MODE="standard", AWS_MAX_ATTEMPTS="8")
    dump = subprocess.Popen(
        ["pg_dump", "--format=custom", "--compress=6", "--no-owner", "--no-privileges",
         "--dbname", os.environ["DATABASE_URL"]],
        stdout=subprocess.PIPE,
    )
    try:
        # Keep the upload open until pg_dump reports success. A partial dump must
        # not be finalized as an object when pg_dump exits with an error.
        with subprocess.Popen(
            ["aws", "s3", "cp", "-", uri, *options, "--expected-size", "107374182400",
             "--sse", "AES256", "--metadata", f"run-id={run_id}"],
            stdin=subprocess.PIPE,
            env=aws_env,
        ) as writer:
            def check_dump():
                if dump.wait() != 0:
                    writer.terminate()
                    try:
                        writer.stdin.close()
                    except BrokenPipeError:
                        pass
                    raise DumpError("pg_dump failed")

            result = transfer(dump.stdout, writer.stdin, check_dump)
            if writer.wait() != 0 or result[1] == 0:
                raise RuntimeError("Backup upload failed or archive was empty")
            return result
    finally:
        if dump.poll() is None:
            dump.terminate()
        dump.wait()
        dump.stdout.close()


def verify_object_size(key, expected_size):
    command = [
        "aws", "s3api", "head-object",
        "--bucket", os.environ["S3_BUCKET_NAME"], "--key", key,
        "--region", os.environ["AWS_REGION"],
        "--endpoint-url", os.environ["S3_ENDPOINT_URL"],
        "--query", "ContentLength", "--output", "text",
    ]
    for attempt in range(1, 6):
        result = subprocess.run(command, capture_output=True, text=True)
        if result.returncode == 0:
            if result.stdout.strip() != str(expected_size):
                raise RuntimeError("Uploaded object size mismatch")
            return
        if attempt < 5:
            time.sleep(attempt * 2)
    raise RuntimeError("Stored archive unavailable after five HeadObject attempts")


def verify(uri, options, expected):
    with subprocess.Popen(
        ["aws", "s3", "cp", uri, "-", *options], stdout=subprocess.PIPE
    ) as reader, subprocess.Popen(
        ["pg_restore", "--exit-on-error", "--file=/dev/null"], stdin=subprocess.PIPE
    ) as restore:
        try:
            actual = transfer(reader.stdout, restore.stdin)
        except BrokenPipeError:
            reader.terminate()
            raise
        if reader.wait() != 0 or restore.wait() != 0 or actual != expected:
            raise RuntimeError("Stored archive failed the readback or restore check")


def main():
    key, run_id = sys.argv[1:]
    uri = f"s3://{os.environ['S3_BUCKET_NAME']}/{key}"
    options = [
        "--region", os.environ["AWS_REGION"],
        "--endpoint-url", os.environ["S3_ENDPOINT_URL"],
        "--only-show-errors",
    ]
    try:
        evidence = upload(uri, options, run_id)
    except DumpError as error:
        print(f"Backup transfer: {error}", file=sys.stderr)
        return 9
    except (OSError, RuntimeError) as error:
        print(f"Backup transfer: {error}", file=sys.stderr)
        return 10
    try:
        verify_object_size(key, evidence[1])
    except (OSError, RuntimeError) as error:
        print(f"Backup object check: {error}", file=sys.stderr)
        return 12
    try:
        verify(uri, options, evidence)
    except (OSError, RuntimeError) as error:
        print(f"Backup verification: {error}", file=sys.stderr)
        return 11
    print(*evidence)
    return 0


if __name__ == "__main__":
    sys.exit(main())
