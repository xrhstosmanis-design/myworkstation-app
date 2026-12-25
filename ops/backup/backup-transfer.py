"""Transfer a custom PostgreSQL archive without buffering it on disk."""
import hashlib
import os
import secrets
import select
import threading
import subprocess
import sys
import time


# Reset whenever a byte moves: this is not a limit on the whole backup. Both
# budgets are far above a normal night (about five minutes in total), so they
# only end a run that would otherwise hang until somebody notices.
PIPE_IDLE_SECONDS = 600
CHILD_EXIT_SECONDS = 300
HEAD_ATTEMPT_SECONDS = 60


def transfer(source, destination, before_close=None):
    """Copy between two local process pipes; fail if nothing moves for too long."""
    checksum = hashlib.sha256()
    size = 0
    source_fd, destination_fd = source.fileno(), destination.fileno()
    os.set_blocking(source_fd, False)
    os.set_blocking(destination_fd, False)

    def ready(readers, writers):
        if not any(select.select(readers, writers, [], PIPE_IDLE_SECONDS)):
            raise RuntimeError("Backup stream made no progress")

    while True:
        ready([source_fd], [])
        try:
            chunk = os.read(source_fd, 1024 * 1024)
        except BlockingIOError:
            continue
        if not chunk:
            break
        checksum.update(chunk)
        size += len(chunk)
        pending = memoryview(chunk)
        while pending:
            ready([], [destination_fd])
            try:
                pending = pending[os.write(destination_fd, pending):]
            except BlockingIOError:
                continue
    if before_close is not None:
        before_close(size)
    destination.close()
    return checksum.hexdigest(), size


def bounded_exit(process):
    try:
        return process.wait(timeout=CHILD_EXIT_SECONDS)
    except subprocess.TimeoutExpired:
        raise RuntimeError("Backup process did not exit after the stream ended") from None


def stop_child(process, pipe):
    """End a local child that may ignore SIGTERM. A dump holds database locks."""
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
    try:
        pipe.close()
    except BrokenPipeError:
        pass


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
    packet = os.read(observer.stdout.fileno(), 4096)
    if not packet.endswith(b"\n"):
        return b""
    # One read can return several samples when this thread was scheduled late.
    # That is healthy. A blocker in any of them counts, otherwise the newest.
    states = [line.strip() for line in packet[:-1].split(b"\n")]
    if any(state not in (b"ABSENT", b"RUNNING", b"BLOCKING") for state in states):
        return b""
    return b"BLOCKING" if b"BLOCKING" in states else states[-1]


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
        def check_dump(size):
            # Closing the uploader's stdin publishes the object, so everything
            # that can reject the archive has to be decided before that.
            if bounded_exit(dump) != 0 or failure:
                raise DumpError("pg_dump failed")
            if size == 0:
                raise DumpError("pg_dump produced an empty archive")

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
        writer = subprocess.Popen(
            ["aws", "s3", "cp", "-", uri, *options, "--expected-size", "107374182400",
             "--sse", "AES256", "--metadata", f"run-id={run_id}"],
            stdin=subprocess.PIPE,
            env=aws_env,
        )
        try:
            result = guarded_transfer(observer, dump, writer)
            if bounded_exit(writer) != 0:
                raise RuntimeError("Backup upload failed")
            return result
        finally:
            stop_child(writer, writer.stdin)
    finally:
        stop_child(dump, dump.stdout)


def verify_object_size(key, expected_size):
    command = [
        "aws", "s3api", "head-object",
        "--bucket", os.environ["S3_BUCKET_NAME"], "--key", key,
        "--region", os.environ["AWS_REGION"],
        "--endpoint-url", os.environ["S3_ENDPOINT_URL"],
        "--query", "ContentLength", "--output", "text",
    ]
    for attempt in range(1, 6):
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=HEAD_ATTEMPT_SECONDS)
        except subprocess.TimeoutExpired:
            result = None
        if result is not None and result.returncode == 0:
            if result.stdout.strip() != str(expected_size):
                raise RuntimeError("Uploaded object size mismatch")
            return
        if attempt < 5:
            time.sleep(attempt * 2)
    raise RuntimeError("Stored archive unavailable after five HeadObject attempts")


def verify(uri, options, expected):
    reader = subprocess.Popen(["aws", "s3", "cp", uri, "-", *options], stdout=subprocess.PIPE)
    try:
        restore = subprocess.Popen(
            ["pg_restore", "--exit-on-error", "--file=/dev/null"], stdin=subprocess.PIPE
        )
        try:
            actual = transfer(reader.stdout, restore.stdin)
            if bounded_exit(reader) != 0 or bounded_exit(restore) != 0 or actual != expected:
                raise RuntimeError("Stored archive failed the readback or restore check")
        finally:
            stop_child(restore, restore.stdin)
    finally:
        stop_child(reader, reader.stdout)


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
