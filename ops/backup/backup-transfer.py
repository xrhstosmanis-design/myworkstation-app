"""Transfer a custom PostgreSQL archive without buffering it on disk."""
from datetime import datetime, timedelta, timezone
import re
import hashlib
import json
import os
import secrets
import select
import threading
import subprocess
import sys
import time


# Idle budget is reset only by actual bytes moved on a local pipe.
# This is not a total backup-duration limit; slow-but-progressing large
# archives must remain supported. Confirm budgets before LAB admission.
PIPE_IDLE_SECONDS = 120
CHILD_EXIT_SECONDS = 30


def transfer(source, destination, before_close=None):
    """Move local owned process pipes with a no-progress deadline."""
    checksum = hashlib.sha256()
    size = 0
    source_fd, destination_fd = source.fileno(), destination.fileno()
    # Avoid buffered blocking writes/reads and unbounded close-flush.
    # Callers own these pipe descriptors; never pass a real network fd.
    os.set_blocking(source_fd, False)
    os.set_blocking(destination_fd, False)
    deadline = time.monotonic() + PIPE_IDLE_SECONDS
    chunk = b""
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise RuntimeError("Backup stream made no progress")
        if not chunk:
            if not select.select([source_fd], [], [], remaining)[0]:
                raise RuntimeError("Backup stream made no progress")
            try:
                chunk = memoryview(os.read(source_fd, 1024 * 1024))
            except BlockingIOError:
                continue
            if not chunk:
                break
            deadline = time.monotonic() + PIPE_IDLE_SECONDS
        else:
            if not select.select([], [destination_fd], [], remaining)[1]:
                raise RuntimeError("Backup stream made no progress")
            try:
                written = os.write(destination_fd, chunk)
            except BlockingIOError:
                continue
            if written <= 0:
                raise RuntimeError("Backup stream made no progress")
            checksum.update(chunk[:written])
            size += written
            chunk = chunk[written:]
            deadline = time.monotonic() + PIPE_IDLE_SECONDS
    if before_close is not None:
        before_close(size)
    destination.close()
    return checksum.hexdigest(), size


def bounded_exit(process):
    try:
        return process.wait(timeout=CHILD_EXIT_SECONDS)
    except subprocess.TimeoutExpired:
        raise RuntimeError("Backup subprocess did not exit after EOF") from None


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
    # A pipe read can contain multiple complete psql watch responses.
    # Do not mistake a healthy batch for a malformed single response.
    # Partial/malformed responses still fail closed, and no older healthy
    # response may conceal a blocker or a loss of dump visibility.
    packet = os.read(observer.stdout.fileno(), 4096)
    if not packet.endswith(b"\n"):
        return b""
    states = packet[:-1].split(b"\n")
    if any(state not in (b"ABSENT", b"RUNNING", b"BLOCKING") for state in states):
        return b""
    if b"BLOCKING" in states:
        return b"BLOCKING"
    if all(state == b"ABSENT" for state in states):
        return b"ABSENT"
    if all(state == b"RUNNING" for state in states):
        return b"RUNNING"
    # Mixed ABSENT/RUNNING is not proof of observer readiness or
    # uninterrupted visibility. Reject rather than hide the ambiguity.
    return b""


def watch_dump(observer, dump, writer, failure, done, observed=None):
    # The stream may stall on S3 backpressure, so this must not share the
    # thread that copies stdout. Never signal a remote backend or store.
    missing_since = time.monotonic()
    try:
        while not done.is_set() and dump.poll() is None:
            state = heartbeat(observer, 1.5)
            # A pending sample can carry a blocker even as pg_dump exits.
            # Do not let a concurrent exit suppress that evidence.
            if state == b"BLOCKING":
                reason = StoreLockConflict("dump blocking another session")
                break
            if done.is_set() or dump.poll() is not None:
                if state not in (b"ABSENT", b"RUNNING"):
                    reason = GuardUnavailable("lock observer failed at dump exit")
                    break
                return
            if state == b"RUNNING":
                if observed is not None:
                    observed.set()
                missing_since = None
                continue
            if state == b"ABSENT" and missing_since is not None and time.monotonic() - missing_since < 2:
                continue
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
    observed = threading.Event()
    watcher = threading.Thread(target=watch_dump, args=(observer, dump, writer, failure, done, observed))
    watcher.start()
    try:
        def check_dump(size):
            if bounded_exit(dump) != 0:
                raise DumpError("pg_dump failed")
            # Synchronize before transfer() lets the uploader see normal EOF.
            # The observer's bounded heartbeat may still be in flight.
            done.set()
            watcher.join()
            if failure:
                raise failure[0]
            if not observed.is_set():
                raise GuardUnavailable("dump completed without a confirmed RUNNING sample")
            # Closing the uploader pipe commits the object, even for an
            # empty producer with exit status zero. Abort before normal EOF.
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
            if bounded_exit(writer) != 0 or result[1] == 0:
                raise RuntimeError("Backup upload failed or archive was empty")
            return result
        finally:
            stop_verification_child(writer, writer.stdin)
    finally:
        # The uploader can fail to start before the watchdog exists. The
        # local dump may already hold database locks. Do not wait forever
        # for a producer that does not respond to graceful termination.
        try:
            if dump.poll() is None:
                dump.terminate()
            try:
                dump.wait(timeout=2)
            except subprocess.TimeoutExpired:
                dump.kill()
                try:
                    dump.wait(timeout=2)
                except subprocess.TimeoutExpired as error:
                    raise DumpError("local dump did not exit after cancellation") from error
        finally:
            dump.stdout.close()


# Both HEAD observations share an I/O/backoff budget. Do not count the
# potentially large archive readback itself against a HEAD-only budget.
HEAD_ATTEMPT_SECONDS = 15
HEAD_TOTAL_SECONDS = 95


class HeadBudget:
    def __init__(self):
        self.remaining = HEAD_TOTAL_SECONDS


def object_expiry(obj, policy):
    # A bucket default alone does not establish protection of this object.
    stamp = obj["ObjectLockRetainUntilDate"]
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])", stamp):
        raise ValueError()
    until = datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(timezone.utc)
    mode, minimum = policy
    if (obj["ObjectLockMode"] != mode or until < minimum
            or until <= datetime.now(timezone.utc)):
        raise ValueError()
    return until


def cli_json(raw):
    """Reject ambiguous evidence at any nesting level before reading fields."""
    def unique_members(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                raise ValueError("Duplicate JSON member")
            obj[key] = value
        return obj

    def reject_constant(_):
        raise ValueError("Invalid JSON constant")

    try:
        return json.loads(raw, object_pairs_hook=unique_members, parse_constant=reject_constant)
    except RecursionError:
        raise ValueError("Excessive JSON depth") from None


# Metadata is small even with a maximum sized object user-metadata block.
# Never accumulate uncapped process output or echo provider diagnostics.
CLI_METADATA_MAX_BYTES = 64 * 1024


def capture_cli_metadata(command, timeout):
    deadline = time.monotonic() + timeout
    process = subprocess.Popen(
        command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env=dict(os.environ, AWS_PAGER="", AWS_CLI_AUTO_PROMPT="off"),
    )
    try:
        fd = process.stdout.fileno()
        os.set_blocking(fd, False)
        result = bytearray()
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not select.select([fd], [], [], remaining)[0]:
                raise subprocess.TimeoutExpired(command, timeout)
            try:
                chunk = os.read(fd, min(8192, CLI_METADATA_MAX_BYTES + 1 - len(result)))
            except BlockingIOError:
                continue
            if not chunk:
                break
            result.extend(chunk)
            if len(result) > CLI_METADATA_MAX_BYTES:
                raise RuntimeError("Backup metadata response exceeds byte limit")
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise subprocess.TimeoutExpired(command, timeout)
        rc = process.wait(timeout=remaining)
        return subprocess.CompletedProcess(command, rc, bytes(result))
    finally:
        stop_verification_child(process, process.stdout)


def verify_object_metadata(key, expected_size, run_id, budget, policy):
    """Observe version/metadata; never emit payloads or provider errors."""
    command = [
        "aws", "s3api", "head-object",
        "--bucket", os.environ["S3_BUCKET_NAME"], "--key", key,
        "--region", os.environ["AWS_REGION"],
        "--endpoint-url", os.environ["S3_ENDPOINT_URL"],
        "--output", "json",
    ]
    start = time.monotonic()
    deadline = start + budget.remaining
    try:
        for attempt in range(1, 6):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RuntimeError("Shared HeadObject time budget exhausted")
            try:
                result = capture_cli_metadata(
                    command, min(HEAD_ATTEMPT_SECONDS, remaining))
            except subprocess.TimeoutExpired:
                result = None
            if result is not None and result.returncode == 0:
                # Reject a response even if launch/cleanup overhead crossed
                # the deadline before the next check.
                if time.monotonic() > deadline:
                    raise RuntimeError("Shared HeadObject time budget exhausted")
                try:
                    obj = cli_json(result.stdout)
                    version = obj["VersionId"]
                    expiry = object_expiry(obj, policy)
                    if (type(obj["ContentLength"]) is not int
                            or obj["ContentLength"] != expected_size
                            or obj["Metadata"]["run-id"] != run_id
                            or obj["ServerSideEncryption"] != "AES256"
                            or obj.get("DeleteMarker", False) is not False
                            or not isinstance(version, str)
                            or not 1 <= len(version) <= 1024
                            or not version.isascii() or not version.isprintable()
                            or version.strip() != version
                            or version.lower() in ("null", "none", "unknown")):
                        raise ValueError()
                except (TypeError, KeyError, ValueError, OverflowError):
                    raise RuntimeError("Object identity or metadata mismatch") from None
                return version, expiry
            if attempt < 5:
                backoff = attempt * 2
                if deadline - time.monotonic() <= backoff:
                    raise RuntimeError("Shared HeadObject time budget exhausted")
                time.sleep(backoff)
        raise RuntimeError("Stored archive unavailable after five HeadObject attempts")
    finally:
        budget.remaining = max(0, budget.remaining - (time.monotonic() - start))


def stop_verification_child(process, pipe):
    # A local readback/verifier can fail to start or stop reading. Close owned
    # descriptors only after cancellation, to avoid blocking on a pipe flush.
    try:
        if process.poll() is None:
            process.terminate()
        try:
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            process.kill()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired as error:
                raise RuntimeError("Local verification process did not exit after cancellation") from error
    finally:
        try:
            pipe.close()
        except BrokenPipeError:
            pass


def verify(key, version, expected):
    # Version-bound GET, never fall back to a key-only read. Archive bytes
    # travel on an inherited pipe independently of CLI response metadata.
    rfd, wfd = os.pipe()
    reader = restore = None
    with os.fdopen(rfd, "rb") as payload:
        try:
            try:
                reader = subprocess.Popen(
                    ["aws", "s3api", "get-object", "--bucket", os.environ["S3_BUCKET_NAME"],
                     "--key", key, "--version-id", version,
                     "--region", os.environ["AWS_REGION"],
                     "--endpoint-url", os.environ["S3_ENDPOINT_URL"],
                     "--query", "VersionId", "--output", "json",
                     f"/proc/self/fd/{wfd}"],
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                    pass_fds=(wfd,), env=dict(os.environ, AWS_PAGER=""))
            finally:
                os.close(wfd)
            restore = subprocess.Popen(
                ["pg_restore", "--exit-on-error", "--file=/dev/null"], stdin=subprocess.PIPE
            )
            actual = transfer(payload, restore.stdin)
            if bounded_exit(reader) != 0 or bounded_exit(restore) != 0 or actual != expected:
                raise RuntimeError("Stored archive failed the readback or restore check")
            # Must have a valid explicit returned VersionId. Missing support,
            # truncated response, an unexpected writer, or drift fails closed.
            os.set_blocking(reader.stdout.fileno(), False)
            raw = os.read(reader.stdout.fileno(), 4097)
            if len(raw) > 4096 or os.read(reader.stdout.fileno(), 1):
                raise RuntimeError("Version-bound readback receipt invalid")
            try:
                returned = cli_json(raw)
            except (TypeError, ValueError):
                raise RuntimeError("Version-bound readback receipt invalid") from None
            if returned != version:
                raise RuntimeError("Version-bound readback receipt mismatch")
        finally:
            try:
                if restore is not None:
                    stop_verification_child(restore, restore.stdin)
            finally:
                if reader is not None:
                    stop_verification_child(reader, reader.stdout)


def require_default_retention():
    """Structural check only. Operators still review the exact approved policy.

    Neither versioning nor SSE enforces retention. No write, permission
    change or fallback to an unlocked bucket is appropriate here.
    """
    result = capture_cli_metadata(
        ["aws", "s3api", "get-object-lock-configuration",
         "--bucket", os.environ["S3_BUCKET_NAME"],
         "--region", os.environ["AWS_REGION"],
         "--endpoint-url", os.environ["S3_ENDPOINT_URL"],
         "--output", "json"],
        15,
    )
    result.check_returncode()
    config = cli_json(result.stdout)["ObjectLockConfiguration"]
    if config["ObjectLockEnabled"] != "Enabled":
        raise ValueError("Object Lock disabled")
    policy = config["Rule"]["DefaultRetention"]
    if type(policy) is not dict or policy.get("Mode") not in ("GOVERNANCE", "COMPLIANCE"):
        raise ValueError("missing default retention mode")
    duration = set(policy) - {"Mode"}
    if duration not in ({"Days"}, {"Years"}):
        raise ValueError("ambiguous default retention")
    unit = duration.pop()
    value = policy[unit]
    if type(value) is not int or value <= 0:
        raise ValueError("invalid default retention")
    # Conservative lower bound from preflight, not a substitute for policy approval.
    start = datetime.now(timezone.utc).replace(microsecond=0)
    if unit == "Days":
        minimum = start + timedelta(days=value)
    else:
        # Fail closed on ambiguous calendar dates such as February 29.
        minimum = start.replace(year=start.year + value)
    return policy["Mode"], minimum


def main():
    key, run_id = sys.argv[1:]
    uri = f"s3://{os.environ['S3_BUCKET_NAME']}/{key}"
    options = [
        "--region", os.environ["AWS_REGION"],
        "--endpoint-url", os.environ["S3_ENDPOINT_URL"],
        "--only-show-errors",
    ]
    try:
        policy = require_default_retention()
    except (OverflowError, OSError, subprocess.SubprocessError, RuntimeError, ValueError, TypeError, KeyError):
        # Never log CLI output, policy details or credentials.
        print("Backup preflight: default Object Lock retention unverified", file=sys.stderr)
        return 15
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
    head_budget = HeadBudget()
    try:
        initial_version, initial_expiry = verify_object_metadata(key, evidence[1], run_id, head_budget, policy)
    except (OSError, RuntimeError) as error:
        print(f"Backup object check: {error}", file=sys.stderr)
        return 12
    try:
        verify(key, initial_version, evidence)
    except (OSError, RuntimeError) as error:
        print(f"Backup verification: {error}", file=sys.stderr)
        return 11
    # Refuse observed latest-version drift even when the pinned GET succeeded.
    try:
        version, expiry = verify_object_metadata(key, evidence[1], run_id, head_budget, policy)
        if expiry < initial_expiry:
            raise RuntimeError("Object retention shortened during readback")
        if version != initial_version:
            raise RuntimeError("Object version changed during readback")
    except (OSError, RuntimeError) as error:
        print(f"Backup object check: {error}", file=sys.stderr)
        return 12
    print(*evidence)
    return 0


if __name__ == "__main__":
    sys.exit(main())
