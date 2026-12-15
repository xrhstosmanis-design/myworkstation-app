#!/usr/bin/env python3
"""Actual synthetic producer/consumer processes, no DB, provider or backup."""
import contextlib,hashlib,io,os,pathlib,runpy,signal,subprocess,sys,tempfile,time
DATA=b"synthetic09-pipe-deadline\n"*100000
EVIDENCE=(hashlib.sha256(DATA).hexdigest(),len(DATA))

def fake_source(kind):
    if kind.endswith("source-idle"):
        time.sleep(20)
    if kind.endswith("partial-idle"):
        os.write(1,DATA[:4096]);time.sleep(20)
    sys.stdout.buffer.write(DATA);sys.stdout.buffer.flush()
    if kind.endswith("source-exit-hang"):
        os.close(1);time.sleep(20)

def fake_sink(kind):
    if kind.endswith("sink-idle"):time.sleep(20)
    data=sys.stdin.buffer.read()
    assert data==DATA,(len(data),len(DATA))
    if kind.endswith("sink-exit-hang"):time.sleep(20)

def runner(path,kind):
    w=runpy.run_path(path);entry=w["main"];g=entry.__globals__
    g["require_default_retention"]=lambda:None
    g["verify_object_metadata"]=lambda *a:("synthetic-v1",1)
    # Set deliberately short candidate budgets. Missing original timeout
    # constants are not invented, so baseline remains blocked.
    if "PIPE_IDLE_SECONDS" in g:g["PIPE_IDLE_SECONDS"]=0.35
    if "CHILD_EXIT_SECONDS" in g:g["CHILD_EXIT_SECONDS"]=0.35
    upload=kind.startswith("upload")
    if upload:
        g["upload"]=lambda uri,options,run:g["stream_upload"](uri,options,run,"synthetic-no-database-uri",None)
        g["verify"]=lambda *a:None
    else:
        g["upload"]=lambda *a:EVIDENCE
    def heartbeat(*a):
        time.sleep(.025);return b"RUNNING"
    g["heartbeat"]=heartbeat
    original=subprocess.Popen;children=[];calls=[]
    def only_local(args,**kw):
        calls.append(args[0])
        if args[0]=="pg_dump":
            assert upload
            child=original([sys.executable,__file__,"source",kind], stdout=subprocess.PIPE)
        elif args[0]=="aws":
            if upload:
                assert args[1:4]==["s3","cp","-"]
                child=original([sys.executable,__file__,"sink",kind], stdin=subprocess.PIPE)
            else:
                assert args[1:3]==["s3api","get-object"] and args[args.index("--version-id")+1]=="synthetic-v1"
                child=original([sys.executable,"-c",
                    "import os,runpy,sys; fd=int(sys.argv[1]); receipt=os.dup(1); os.dup2(fd,1); os.close(fd); "
                    "w=runpy.run_path(sys.argv[2]); w['fake_source'](sys.argv[3]); os.write(receipt,bytes([34])+b'synthetic-v1'+bytes([34])); os.close(receipt)",
                    str(kw["pass_fds"][0]),__file__,kind],stdout=subprocess.PIPE,pass_fds=kw["pass_fds"])
        elif args[0]=="pg_restore":
            assert not upload
            child=original([sys.executable,__file__,"sink",kind], stdin=subprocess.PIPE)
        else:raise AssertionError("unexpected external executable")
        children.append(child);return child
    subprocess.Popen=only_local
    os.environ.update(S3_BUCKET_NAME="synthetic",AWS_REGION="synthetic",S3_ENDPOINT_URL="synthetic-not-an-endpoint")
    old=sys.argv;sys.argv=[path,"no-object","synthetic"]
    out,err=io.StringIO(),io.StringIO()
    try:
        with contextlib.redirect_stdout(out),contextlib.redirect_stderr(err):
            rc=entry()
        valid=kind.endswith("valid")
        assert rc==(0 if valid else 10 if upload else 11),(rc,err.getvalue())
        assert bool(out.getvalue())==valid
        if valid:assert out.getvalue().strip()==f"{EVIDENCE[0]} {EVIDENCE[1]}"
        else:assert "no progress" in err.getvalue() or "after EOF" in err.getvalue(),err.getvalue()
        assert len(children)==2 and all(c.poll() is not None and (c.stdout is None or c.stdout.closed) and (c.stdin is None or c.stdin.closed) for c in children)
        assert calls==(["pg_dump","aws"] if upload else ["aws","pg_restore"])
        print(f"exit={rc} bytes={EVIDENCE[1] if valid else 0} receipt={valid} children={[x.returncode for x in children]} both reaped and pipes closed")
    finally:
        subprocess.Popen=original;sys.argv=old
        for c in children:
            if c.poll() is None:c.kill();c.wait(timeout=2)

def parent(path):
    kinds=[f"{prefix}-{suffix}" for prefix in ("upload","readback") for suffix in ("valid","source-idle","partial-idle","sink-idle","source-exit-hang","sink-exit-hang")]
    count=0
    for kind in kinds:
        t=time.monotonic()
        with tempfile.TemporaryDirectory() as td:
            p=subprocess.Popen([sys.executable,__file__,"runner",path,kind],start_new_session=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env={"PATH":"/usr/bin:/bin","HOME":td,"LANG":"C"})
            try:out,err=p.communicate(timeout=2.8)
            except subprocess.TimeoutExpired:
                os.killpg(p.pid,signal.SIGKILL);p.communicate(timeout=2)
                print(f"FAIL {kind}: synthetic group exceeded 2.8s outer deadline, killed locally",flush=True);continue
            if p.returncode==0:
                count+=1;print(f"PASS {kind}: {time.monotonic()-t:.3f}s {out.decode().strip()}",flush=True)
            else:print(f"FAIL {kind}: {err.decode().strip()}",flush=True)
    print(f"{count}/{len(kinds)} stream lifecycle cases PASS")
    sys.exit(0 if count==len(kinds) else 1)

if __name__=="__main__":
    if sys.argv[1]=="source":fake_source(sys.argv[2])
    elif sys.argv[1]=="sink":fake_sink(sys.argv[2])
    elif sys.argv[1]=="runner":runner(*sys.argv[2:])
    else:parent(sys.argv[1])
