"""Stream limits of backup-transfer.py with local child processes only.

No database, bucket or network. Run: python3 ops/backup/test/transfer_limits_test.py
"""
import os
import pathlib
import runpy
import subprocess
import sys
import tempfile
import time
import unittest

SOURCE = pathlib.Path(__file__).resolve().parents[1] / "backup-transfer.py"
POPEN, RUN = subprocess.Popen, subprocess.run
DATA = "b'synthetic-archive-' * 200000"
EMIT = f"import os,signal,sys,time; sys.stdout.buffer.write({DATA}); sys.stdout.flush(); "
IDLE = "import os,signal,sys,time; os.write(1, b'first'); "
STORE = ("import pathlib,sys,time; data = sys.stdin.buffer.read(); "
         "pathlib.Path(sys.argv[1]).write_bytes(data); ")


class Limits(unittest.TestCase):
    def setUp(self):
        self.work = runpy.run_path(str(SOURCE))
        self.g = self.work["main"].__globals__
        # Shipped budgets have to leave room for a slow but healthy night.
        self.assertGreaterEqual(self.g["PIPE_IDLE_SECONDS"], 300)
        self.assertGreaterEqual(self.g["CHILD_EXIT_SECONDS"], 120)
        self.g.update(PIPE_IDLE_SECONDS=.5, CHILD_EXIT_SECONDS=.5, HEAD_ATTEMPT_SECONDS=.3)
        self.g["heartbeat"] = lambda *a: time.sleep(.02) or b"RUNNING"
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.object = pathlib.Path(directory.name) / "object"
        self.children = []
        self.addCleanup(self.restore)

    def restore(self):
        subprocess.Popen, subprocess.run = POPEN, RUN
        for child in self.children:
            self.assertIsNotNone(child.poll(), "child left running")

    def upload(self, dump, sink=STORE):
        def fake(args, **kw):
            code = {"pg_dump": dump, "aws": sink}[args[0]]
            if code is None:
                raise FileNotFoundError("synthetic uploader missing")
            child = POPEN([sys.executable, "-c", code, str(self.object)],
                          **{k: v for k, v in kw.items() if k in ("stdin", "stdout")})
            self.children.append(child)
            return child
        subprocess.Popen = fake
        started = time.monotonic()
        try:
            return self.work["stream_upload"]("s3://synthetic/none", [], "synthetic", "none", None)
        finally:
            subprocess.Popen = POPEN
            self.assertLess(time.monotonic() - started, 8)

    def test_complete_archive_arrives_unchanged(self):
        checksum, size = self.upload(EMIT)
        self.assertEqual(self.object.read_bytes(), eval(DATA))
        self.assertEqual(size, len(eval(DATA)))
        self.assertEqual(len(checksum), 64)

    def test_slow_but_moving_stream_is_not_cancelled(self):
        slow = "import os,time\nfor _ in range(8): os.write(1, b'x'); time.sleep(.2)"
        self.assertEqual(self.upload(slow)[1], 8)

    def test_stalled_dump_is_cancelled_and_never_published(self):
        with self.assertRaisesRegex(RuntimeError, "no progress"):
            self.upload(IDLE + "time.sleep(30)")
        self.assertFalse(self.object.exists())

    def test_stalled_uploader_is_cancelled(self):
        with self.assertRaisesRegex(RuntimeError, "no progress"):
            self.upload(EMIT, "import time; time.sleep(30)")

    def test_dump_that_never_exits_is_not_published(self):
        with self.assertRaisesRegex(RuntimeError, "did not exit"):
            self.upload(EMIT + "os.close(1); time.sleep(30)")
        self.assertFalse(self.object.exists())

    def test_uploader_that_never_exits_is_not_a_success(self):
        with self.assertRaisesRegex(RuntimeError, "did not exit"):
            self.upload(EMIT, STORE + "time.sleep(30)")

    def test_empty_dump_is_not_published(self):
        with self.assertRaisesRegex(self.work["DumpError"], "empty"):
            self.upload("pass")
        self.assertFalse(self.object.exists())

    def test_dump_ignoring_sigterm_is_killed_when_uploader_is_missing(self):
        # The dump may already hold table locks at this point.
        with self.assertRaises(FileNotFoundError):
            self.upload("import signal,time; signal.signal(signal.SIGTERM, signal.SIG_IGN); time.sleep(30)", None)

    def readback(self, reader, restore):
        def fake(args, **kw):
            child = POPEN([sys.executable, "-c", {"aws": reader, "pg_restore": restore}[args[0]], str(self.object)], **kw)
            self.children.append(child)
            return child
        subprocess.Popen = fake
        import hashlib
        data = eval(DATA)
        try:
            self.work["verify"]("s3://synthetic/none", [], (hashlib.sha256(data).hexdigest(), len(data)))
        finally:
            subprocess.Popen = POPEN

    def test_readback(self):
        self.readback(EMIT, STORE)
        for reader, restore, message in (
                (IDLE + "time.sleep(30)", STORE, "no progress"),
                (EMIT, "import time; time.sleep(30)", "no progress"),
                (EMIT, STORE + "time.sleep(30)", "did not exit"),
                (EMIT + "sys.exit(4)", STORE, "failed the readback"),
                (EMIT + "sys.stdout.write('x')", STORE, "failed the readback")):
            with self.subTest(message=message), self.assertRaisesRegex(RuntimeError, message):
                self.readback(reader, restore)

    def test_hanging_size_check_is_retried(self):
        os.environ.update(S3_BUCKET_NAME="synthetic", AWS_REGION="synthetic", S3_ENDPOINT_URL="synthetic")
        answers = ["import time; time.sleep(30)", "print(42)"]
        subprocess.run = lambda args, **kw: RUN([sys.executable, "-c", answers.pop(0)],
                                                **{**kw, "timeout": 5 if len(answers) == 0 else kw["timeout"]})
        pause, self.g["time"].sleep = self.g["time"].sleep, lambda seconds: None
        try:
            self.work["verify_object_size"]("none", 42)
        finally:
            self.g["time"].sleep = pause
        self.assertEqual(answers, [])


class Heartbeat(unittest.TestCase):
    def test_samples(self):
        heartbeat = runpy.run_path(str(SOURCE))["heartbeat"]
        for packet, expected in (
                (b"RUNNING\n", b"RUNNING"), (b"RUNNING\nRUNNING\n", b"RUNNING"),
                (b"ABSENT\nRUNNING\n", b"RUNNING"), (b"RUNNING\nABSENT\n", b"ABSENT"),
                (b"BLOCKING\nRUNNING\n", b"BLOCKING"), (b"RUNNING\nBLOCKING\n", b"BLOCKING"),
                (b"RUNNING\nBLOCK", b""), (b"RUNNING\nERROR\n", b""), (b"", b"")):
            with self.subTest(packet=packet):
                read_fd, write_fd = os.pipe()
                os.write(write_fd, packet)
                os.close(write_fd)
                with os.fdopen(read_fd, "rb", buffering=0) as pipe:
                    self.assertEqual(heartbeat(type("Observer", (), {"stdout": pipe}), .2), expected)


if __name__ == "__main__":
    unittest.main()
