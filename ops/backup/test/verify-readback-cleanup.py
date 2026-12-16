#!/usr/bin/env python3
"""Offline readback process lifecycle regression; no real S3 or archive is used."""
import contextlib
import hashlib
import io
import os
import pathlib
import runpy
import signal
import subprocess
import sys
import tempfile
import time

DATA = b"synthetic09-readback\n" * 100000
EVIDENCE = (hashlib.sha256(DATA).hexdigest(), len(DATA))

def fake_reader(ready, kind):
    if kind in ("verifier-start-failure", "verifier-early-exit"):
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        pathlib.Path(ready).touch()
        # Real local producer, writes to pipe, and survives broken pipe/TERM.
        try:
            while True:
                os.write(1, DATA[:65536])
        except BrokenPipeError:
            time.sleep(60)
    else:
        pathlib.Path(ready).touch()
        sys.stdout.buffer.write(DATA)
        sys.stdout.buffer.flush()
        if kind == "reader-exit-error":
            sys.exit(4)

def fake_verifier(kind):
    if kind == "verifier-early-exit":
        sys.stdin.buffer.read(1)
        sys.exit(5)
    assert sys.stdin.buffer.read() == DATA
    if kind == "verifier-exit-error":
        sys.exit(6)

def runner(source, kind, tmp):
    work = runpy.run_path(source)
    entry = work["main"]
    g = entry.__globals__
    expected = EVIDENCE
    if kind == "digest-mismatch":
        expected = ("0" * 64, expected[1])
    if kind == "size-mismatch":
        expected = (expected[0], expected[1] + 1)
    # Verify only; never run upload nor head-object operations.
    g["upload"] = lambda *a: expected
    g["verify_object_metadata"] = lambda *a: ("synthetic-v1",1)
    g["require_default_retention"] = lambda: None
    original = subprocess.Popen
    children = []
    calls = []
    ready = pathlib.Path(tmp) / "ready"
    def local_only(args, **kw):
        calls.append(args[0])
        if args[0] == "aws":
            assert args[1:3] == ["s3api", "get-object"] and args[args.index("--version-id")+1]=="synthetic-v1"
            if kind == "reader-start-failure":
                raise FileNotFoundError("synthetic reader unavailable")
            child = original([sys.executable, "-c",
                "import os,runpy,sys; fd=int(sys.argv[1]); receipt=os.dup(1); os.dup2(fd,1); os.close(fd); "
                "w=runpy.run_path(sys.argv[2]); w['fake_reader'](sys.argv[3],sys.argv[4]); os.write(receipt,bytes([34])+b'synthetic-v1'+bytes([34])); os.close(receipt)",
                str(kw["pass_fds"][0]), __file__, str(ready), kind],stdout=subprocess.PIPE,pass_fds=kw["pass_fds"])
            children.append(child)
            deadline = time.monotonic() + 2
            while not ready.exists():
                assert time.monotonic() < deadline
                time.sleep(.005)
            return child
        if args[0] == "pg_restore":
            assert args[1:] == ["--exit-on-error","--file=/dev/null"]
            if kind == "verifier-start-failure":
                raise FileNotFoundError("synthetic verifier unavailable")
            child = original([sys.executable, __file__, "--verifier", kind], stdin=subprocess.PIPE)
            children.append(child)
            return child
        raise AssertionError("unexpected external executable")
    subprocess.Popen = local_only
    os.environ.update(S3_BUCKET_NAME="synthetic",AWS_REGION="synthetic",S3_ENDPOINT_URL="synthetic-not-an-endpoint")
    sys.argv = [source, "no-object","synthetic"]
    out, err = io.StringIO(), io.StringIO()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = entry()
        if kind == "valid":
            assert code == 0 and out.getvalue().strip() == f"{expected[0]} {expected[1]}" and not err.getvalue()
        else:
            assert code == 11 and not out.getvalue() and "Backup verification:" in err.getvalue(), (code,out.getvalue(),err.getvalue())
        assert all(child.poll() is not None and
                   (child.stdout is None or child.stdout.closed) and
                   (child.stdin is None or child.stdin.closed)
                   for child in children), [(p.poll(), p.stdout and p.stdout.closed, p.stdin and p.stdin.closed) for p in children]
        assert calls == (["aws"] if kind == "reader-start-failure" else ["aws","pg_restore"])
        print(f"exit={code} receipt={'yes' if out.getvalue() else 'no'} children={[p.returncode for p in children]} all pipes closed")
    finally:
        subprocess.Popen = original
        # The runner can only reap started synthetic children. Outer timeout
        # kills the synthetic process group if the code hangs.
        for p in children:
            if p.poll() is None:
                p.kill()
                p.wait(timeout=2)

def parent(source):
    cases = ["valid","reader-start-failure","verifier-start-failure","verifier-early-exit",
             "reader-exit-error","verifier-exit-error","digest-mismatch","size-mismatch"]
    n = 0
    for kind in cases:
        with tempfile.TemporaryDirectory() as tmp:
            start = time.monotonic()
            p = subprocess.Popen([sys.executable,__file__,"--runner",source,kind,tmp],
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE,start_new_session=True,
                                 env={"PATH":"/usr/bin:/bin","HOME":tmp,"LANG":"C"})
            try:
                out,err = p.communicate(timeout=4.5)
            except subprocess.TimeoutExpired:
                os.killpg(p.pid,signal.SIGKILL)
                p.communicate(timeout=2)
                print(f"FAIL {kind}: exceeded harness deadline 4.5s, synthetic group reaped")
                continue
            elapsed = time.monotonic()-start
            if p.returncode:
                print(f"FAIL {kind}: {elapsed:.3f}s: {err.decode().strip()}")
            else:
                print(f"PASS {kind}: {elapsed:.3f}s {out.decode().strip()}")
                n += 1
    print(f"{n}/{len(cases)} readback lifecycle cases PASS")
    return 0 if n == len(cases) else 1

if __name__ == "__main__":
    if sys.argv[1] == "--reader": fake_reader(sys.argv[2],sys.argv[3])
    elif sys.argv[1] == "--verifier": fake_verifier(sys.argv[2])
    elif sys.argv[1] == "--runner": runner(*sys.argv[2:])
    else: sys.exit(parent(sys.argv[1]))
