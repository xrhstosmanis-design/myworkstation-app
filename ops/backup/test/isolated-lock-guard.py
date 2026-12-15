"""Run manually as an unprivileged user with matching PostgreSQL tools on PATH."""
import os
from pathlib import Path
import runpy
import select
import socket
import secrets
import subprocess
import tempfile
import threading
import time
import uuid

worker = runpy.run_path(str(Path(__file__).resolve().parents[1] / "backup-transfer.py"))


def exercise(port):
    # Random localhost port and new cluster only. No configured database or bucket.
    database = f"postgresql://guardtest@127.0.0.1:{port}/postgres?connect_timeout=2"
    sql = ["psql", "-XAtqw", "-v", "ON_ERROR_STOP=1", database, "-c"]
    subprocess.run(sql + ["CREATE TABLE fixture AS SELECT i,md5(i::text) AS value "
                          "FROM generate_series(1,100000) i"], check=True)
    tag = "mws-dump-" + uuid.uuid4().hex
    observer = worker["start_observer"](database, tag)
    try:
        # Keep the actual pg_dump pipe full to model a slow object store.
        with subprocess.Popen(["pg_dump", "--format=custom", "--dbname",
                               database + "&application_name=" + tag],
                              stdout=subprocess.PIPE) as dump, \
                subprocess.Popen(["sleep", "10"]) as sink:
            stopped = threading.Event()
            errors = []
            guard = threading.Thread(target=worker["watch_dump"],
                                     args=(observer, dump, sink, errors, stopped))
            try:
                if not select.select([dump.stdout], [], [], 5)[0]:
                    raise RuntimeError("no dump output")
                guard.start()
                deadline = time.monotonic() + 4
                while True:
                    query = ("SELECT count(*) FROM pg_locks JOIN pg_stat_activity USING(pid) "
                             "WHERE application_name='" + tag + "' AND granted "
                             "AND relation='fixture'::regclass AND mode='AccessShareLock'")
                    if subprocess.check_output(sql + [query], timeout=2).strip() == b"1":
                        break
                    if time.monotonic() > deadline:
                        raise RuntimeError("dump lock not observed")
                    time.sleep(.05)
                subprocess.run(sql + ["SELECT 1 FROM fixture LIMIT 1"], check=True, timeout=2)
                subprocess.run(sql + ["BEGIN; LOCK TABLE fixture IN ACCESS EXCLUSIVE MODE; ROLLBACK"],
                               timeout=4, check=True)
                guard.join(2)
                if len(errors) != 1 or not isinstance(errors[0], worker["StoreLockConflict"]):
                    raise RuntimeError("expected lock conflict was not reported")
                if dump.wait(timeout=2) == 0 or sink.wait(timeout=2) == 0:
                    raise RuntimeError("stream was not interrupted")
            finally:
                stopped.set()
                dump.kill()
                sink.kill()
                if guard.is_alive():
                    guard.join(2)
    finally:
        worker["stop_observer"](observer)


if __name__ == "__main__":
    for key in list(os.environ):
        if key.startswith(("PG", "AWS_", "S3_", "BACKUP_")) or key == "DATABASE_URL":
            del os.environ[key]
    with tempfile.TemporaryDirectory(prefix="mws-guard-", dir="/tmp") as directory:
        data = str(Path(directory) / "data")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        password = Path(directory) / "password"
        os.environ["PGPASSWORD"] = secrets.token_urlsafe(24)
        password.write_text(os.environ["PGPASSWORD"] + "\n")
        subprocess.run(["initdb", "-D", data, "-U", "guardtest", "-A", "scram-sha-256",
                        "--pwfile=" + str(password),
                        "--no-locale", "-E", "UTF8"], check=True, stdout=subprocess.DEVNULL)
        control = ["pg_ctl", "-D", data, "-w"]
        subprocess.run(control + ["-l", directory + "/server.log", "-o",
                                  f"-h 127.0.0.1 -p {port} -c unix_socket_directories=''", "start"], check=True)
        try:
            exercise(port)
        finally:
            subprocess.run(control + ["-m", "fast", "stop"], check=True)
    print("Isolated dump yielded to schema lock")
