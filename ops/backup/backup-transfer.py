"""Transfer a custom PostgreSQL archive without buffering it on disk."""
import hashlib
import os
import secrets
import select
import threading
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


class GuardUnavailable(DumpError):
    pass


class StoreLockConflict(DumpError):
    pass


def start_observer(database, tag):
    # The tag is generated here, never supplied by the caller. Only look up
    # blockers for sessions actually waiting on a lock in this database.
    sql = f"""
SET default_transaction_read_only = on;
SET statement_timeout = '1s';
SELECT CASE
  WHEN EXISTS (
    SELECT 1 FROM pg_catalog.pg_stat_activity AS src
    JOIN pg_catalog.pg_locks AS waiter ON NOT waiter.granted
    WHERE src.datname = current_database() AND src.usename = current_user
      AND src.application_name = '{tag}' AND waiter.pid IS NOT NULL
      AND src.pid = ANY(pg_catalog.pg_blocking_pids(waiter.pid))
  ) THEN 'BLOCKING'
  WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity
    WHERE datname = current_database() AND usename = current_user
      AND application_name = '{tag}') THEN 'RUNNING'
  ELSE 'ABSENT' END
\\watch 0.25
"""
    observer = subprocess.Popen(
        ["psql", "-X", "-qAtw", "-v", "ON_ERROR_STOP=1", "-d", database, "-f", "-"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env=dict(os.environ, PGCONNECT_TIMEOUT="5", PGAPPNAME="mws-backup-observer"),
    )
    try:
        observer.stdin.write(sql.encode())
        observer.stdin.close()
        if heartbeat(observer, 6) != b"ABSENT":
            raise GuardUnavailable("lock observer not ready")
        return observer
    except BaseException:
        stop_observer(observer)
        raise


def stop_observer(observer):
    if observer.poll() is None:
        observer.kill()
    observer.wait()
    observer.stdout.close()


def heartbeat(observer, timeout):
    if not select.select([observer.stdout], [], [], timeout)[0]:
        return b""
    # A missing newline (partial response) must not hang the watchdog.
    line = os.read(observer.stdout.fileno(), 4096)
    return line.strip() if line.endswith(b"\n") else b""


def watch_dump(observer, dump, writer, failure, done):
    # The stream may stall on S3 backpressure, so this must not share the
    # thread that copies stdout. Never signal a remote backend or store.
    missing_since = time.monotonic()
    try:
        while not done.is_set() and dump.poll() is None:
            state = heartbeat(observer, 1.5)
            if done.is_set() or dump.poll() is not None:
                return
            if state == b"RUNNING":
                missing_since = None
                continue
            if state == b"ABSENT" and missing_since is not None and time.monotonic() - missing_since < 2:
                continue
            if state == b"BLOCKING":
                reason = StoreLockConflict("dump blocking another session")
            else:
                reason = GuardUnavailable("lock observer lost dump visibility")
            break
        else:
            return
    except Exception:
        reason = GuardUnavailable("lock observer failed")
    failure.append(reason)
    dump.kill()
    writer.kill()


def guarded_transfer(observer, dump, writer):
    failure = []
    done = threading.Event()
    watcher = threading.Thread(target=watch_dump, args=(observer, dump, writer, failure, done))
    watcher.start()
    try:
        def check_dump():
            if dump.wait() != 0 or failure:
                writer.kill()
                raise DumpError("pg_dump failed")

        try:
            return transfer(dump.stdout, writer.stdin, check_dump)
        except BaseException:
            # Close the consumer *before* stdin, so a failed producer cannot
            # turn a partial stream into normal end-of-file for the uploader.
            writer.kill()
            try:
                writer.stdin.close()
            except BrokenPipeError:
                pass
            raise
    finally:
        done.set()
        watcher.join()
        if failure:
            raise failure[0]


def upload(uri, options, run_id):
    database = os.environ["DATABASE_URL"]
    if not database.startswith(("postgresql://", "postgres://")):
        raise DumpError("expected PostgreSQL connection URI")
    tag = "mws-dump-" + secrets.token_hex(16)
    tagged = database + ("&" if "?" in database else "?") + "application_name=" + tag
    try:
        observer = start_observer(database, tag)
    except OSError as error:
        raise GuardUnavailable("cannot start lock observer") from error
    try:
        return stream_upload(uri, options, run_id, tagged, observer)
    finally:
        stop_observer(observer)


def stream_upload(uri, options, run_id, tagged, observer):
    aws_env = dict(os.environ, AWS_RETRY_MODE="standard", AWS_MAX_ATTEMPTS="8")
    dump = subprocess.Popen(
        ["pg_dump", "--format=custom", "--compress=6", "--no-owner", "--no-privileges",
         "--lock-wait-timeout=1500ms", "--dbname", tagged],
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
            result = guarded_transfer(observer, dump, writer)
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
    except StoreLockConflict as error:
        print(f"Backup transfer: {error}", file=sys.stderr)
        return 13
    except GuardUnavailable as error:
        print(f"Backup transfer: {error}", file=sys.stderr)
        return 14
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
