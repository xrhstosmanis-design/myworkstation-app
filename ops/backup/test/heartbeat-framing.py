"""Synthetic OS-pipe watchdog regression, no SQL/backup/provider/remote network."""
import os
import pathlib
import runpy
import subprocess
import sys
import threading
import time
import tempfile
import unittest

source = sys.argv.pop(1) if len(sys.argv) > 1 and sys.argv[1].endswith('.py') else str(pathlib.Path(__file__).resolve().parents[1] / 'backup-transfer.py')
worker = runpy.run_path(source)
class Observer:
    def __init__(self):
        rd, self.wr = os.pipe()
        self.stdout = os.fdopen(rd, 'rb', buffering=0)
    def feed(self, raw): os.write(self.wr, raw)
    def close(self):
        os.close(self.wr)
        self.stdout.close()

class Heartbeats(unittest.TestCase):
    def assert_state(self, raw, expected):
        p = Observer()
        try:
            p.feed(raw)
            self.assertEqual(worker['heartbeat'](p, 0.15), expected)
        finally: p.close()
    def test_single(self):
        for state in [b'RUNNING',b'ABSENT',b'BLOCKING']:
            with self.subTest(state=state): self.assert_state(state+b'\n',state)
    def test_coalesced_running(self):
        self.assert_state(b'RUNNING\nRUNNING\n', b'RUNNING')
    def test_coalesced_absent_ready(self):
        self.assert_state(b'ABSENT\nABSENT\n', b'ABSENT')
    def test_blocker_dominates_both_orders(self):
        for packet in [b'RUNNING\nBLOCKING\n',b'BLOCKING\nRUNNING\n',
                       b'ABSENT\nBLOCKING\nRUNNING\n']:
            with self.subTest(packet=packet): self.assert_state(packet,b'BLOCKING')
    def test_visibility_loss_not_hidden(self):
        for packet in [b'RUNNING\nABSENT\n',b'ABSENT\nRUNNING\n']:
            with self.subTest(packet=packet): self.assert_state(packet,b'')
    def test_partial_and_malformed_fail_closed(self):
        for packet in [b'RUN',b'RUNNING\nBLOCK',b'RUNNING\nINVALID\n',b'RUNNING\n\n',
                       b'RUNNING \n',b'\n']:
            with self.subTest(packet=packet): self.assert_state(packet,b'')
    def test_timeout_and_eof(self):
        p=Observer()
        try:
            before=time.monotonic()
            self.assertEqual(worker['heartbeat'](p,0.03),b'')
            self.assertLess(time.monotonic()-before,0.3)
            os.close(p.wr); p.wr=os.open(os.devnull,os.O_WRONLY)
            self.assertEqual(worker['heartbeat'](p,0.03),b'')
        finally: p.close()
    def check_watchdog(self, first, final, cls):
        p=Observer()
        done=threading.Event()
        errors=[]
        procs=[subprocess.Popen([sys.executable,'-c','import time;time.sleep(15)']) for _ in range(2)]
        watch=threading.Thread(target=worker['watch_dump'],args=(p,*procs,errors,done))
        try:
            p.feed(first)
            watch.start()
            if final:
                time.sleep(0.08)
                self.assertEqual([x.poll() for x in procs],[None,None], "healthy batch killed process")
                p.feed(final)
            watch.join(2)
            self.assertFalse(watch.is_alive())
            self.assertEqual(len(errors),1)
            self.assertIsInstance(errors[0],worker[cls])
            for proc in procs:
                self.assertNotEqual(proc.wait(timeout=1),0)
        finally:
            done.set()
            for proc in procs:
                if proc.poll() is None: proc.kill()
                proc.wait(timeout=1)
            watch.join(2)
            p.close()
    def test_actual_processes_survive_healthy_batch_then_blocker_kills_both(self):
        self.check_watchdog(b'RUNNING\nRUNNING\n',b'RUNNING\nBLOCKING\n', 'StoreLockConflict')
    def test_actual_processes_malformed_heartbeat_kills_both(self):
        self.check_watchdog(b'RUNNING\nINVALID\n',None,'GuardUnavailable')
    def test_actual_processes_visibility_lost_kills_both(self):
        self.check_watchdog(b'RUNNING\n',b'RUNNING\nABSENT\n', 'GuardUnavailable')

    def test_real_stream_yields_to_blocker_without_partial_eof_receipt(self):
        # Real local OS pipes and two subprocesses; consumer records a final
        # receipt only after EOF. Neither process uses SQL, network or storage.
        p=Observer()
        with tempfile.TemporaryDirectory() as td:
            first=pathlib.Path(td)/'first-chunk'
            receipt=pathlib.Path(td)/'complete'
            dump=subprocess.Popen([sys.executable,'-c',
                'import sys,time;sys.stdout.buffer.write(b"X"*2097152);sys.stdout.flush();time.sleep(15)'],
                stdout=subprocess.PIPE)
            writer=subprocess.Popen([sys.executable,'-c',
                'import sys,pathlib;first,receipt=map(pathlib.Path,sys.argv[1:]);'
                'd=sys.stdin.buffer.read(65536);first.write_text(str(len(d)));'
                'remaining=sys.stdin.buffer.read();receipt.write_text(str(len(d)+len(remaining)))',
                str(first),str(receipt)],stdin=subprocess.PIPE)
            fired=[]
            def later_blocker():
                deadline=time.monotonic()+2
                while not first.exists() and time.monotonic()<deadline:
                    time.sleep(.01)
                if first.exists():
                    fired.append(True);p.feed(b'RUNNING\nBLOCKING\n')
            thread=threading.Thread(target=later_blocker)
            try:
                p.feed(b'RUNNING\nRUNNING\n')
                thread.start()
                with self.assertRaises(worker['StoreLockConflict']):
                    worker['guarded_transfer'](p,dump,writer)
                self.assertEqual(fired,[True])
                self.assertEqual(first.read_text(),'65536')
                self.assertFalse(receipt.exists(),'partial dump must never receive complete marker')
                for proc in (dump,writer): self.assertNotEqual(proc.wait(timeout=1),0)
            finally:
                thread.join(3)
                for proc in (dump,writer):
                    if proc.poll() is None: proc.kill()
                    proc.wait(timeout=1)
                dump.stdout.close()
                if not writer.stdin.closed: writer.stdin.close()
                p.close()

    def eof_race(self, last, expected, seen=True):
        # A first response can arrive while the producer is still running.
        # Release the pending sample exactly when the writer would receive EOF.
        entry=worker["guarded_transfer"]
        g=entry.__globals__
        saved=g["heartbeat"],g["watch_dump"]
        sync=[]
        def watch(observer,dump,writer,failure,done,*extra):
            sync.append(done)
            return saved[1](observer,dump,writer,failure,done,*extra)
        with tempfile.TemporaryDirectory() as td:
            gate=pathlib.Path(td)/"release"
            receipt=pathlib.Path(td)/"receipt"
            hits=[]
            def sample(*args):
                if not hits and seen:
                    hits.append("running")
                    return b"RUNNING"
                gate.touch()
                if not sync[0].wait(2):
                    raise AssertionError("producer failed to finish")
                hits.append("last")
                return last
            dump=subprocess.Popen([sys.executable,"-c",
              "import time,sys,pathlib\nwhile not pathlib.Path(sys.argv[1]).exists(): time.sleep(.005)\nprint('payload')",
              str(gate)],stdout=subprocess.PIPE)
            writer=subprocess.Popen([sys.executable,"-c",
              "import sys,pathlib;pathlib.Path(sys.argv[1]).write_bytes(sys.stdin.buffer.read())",
              str(receipt)],stdin=subprocess.PIPE)
            g["heartbeat"],g["watch_dump"]=sample,watch
            try:
                if expected:
                    with self.assertRaises(worker[expected]):
                        entry(None,dump,writer)
                else:
                    entry(None,dump,writer)
                writer.wait(timeout=2)
                self.assertIn("last",hits)
                self.assertEqual(receipt.exists(),not expected)
                if not expected:self.assertEqual(receipt.read_bytes(),b"payload\n")
            finally:
                g["heartbeat"],g["watch_dump"]=saved
                for proc in (dump,writer):
                    if proc.poll() is None:proc.kill()
                    proc.wait(timeout=2)
                dump.stdout.close()
                writer.stdin.close()

    def test_blocker_at_eof(self):
        self.eof_race(b"BLOCKING","StoreLockConflict")
    def test_unseen_at_eof(self):
        self.eof_race(b"ABSENT","GuardUnavailable",False)
    def test_observed_normal_exit(self):
        self.eof_race(b"ABSENT",None)

if __name__ == '__main__': unittest.main(verbosity=2)
