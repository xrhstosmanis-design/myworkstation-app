#!/usr/bin/env python3
"""Synthetic two-HEAD timing and recovery, real local child processes only.

Product timers are accelerated using a fake monotonic clock, while real
subprocess.run timeouts are applied to the spawned fixture children.
"""
import contextlib
import io
import json
import os
import runpy
import subprocess
import sys
import types

CASES = {
    # scenario outcomes, readback clock advances, expected exit, expected calls,
    # prior HEAD failure must not create an object reader or SUCCEEDED.
    "normal": (["ok","ok"], 0, 0, 2, 1),
    "second-timeout-recovers": (["ok","timeout","ok"], 0, 0, 3, 1),
    "first-timeout-recovers": (["timeout","ok","ok"], 0, 0, 3, 1),
    "second-all-timeouts": (["ok"]+["timeout"]*5, 0, 12, 6, 1),
    "first-consumes-budget": (["timeout"]*4+["ok","timeout"], 0, 12, 6, 1),
    "first-all-timeouts": (["timeout"]*5, 0, 12, 5, 0),
    "readback-time-excluded": (["ok","ok"], 500, 0, 2, 1),
    "second-metadata-mismatch": (["ok","foreign"], 0, 12, 2, 1),
}

def scenario(source, name):
    outcomes, readback_delay, expected_rc, expected_count, expected_verify=CASES[name]
    w=runpy.run_path(source); entry=w["main"]; g=entry.__globals__
    g["require_default_retention"]=lambda:("GOVERNANCE",g["datetime"](2026,1,1,tzinfo=g["timezone"].utc))
    g["upload"]=lambda *a:("f"*64,250)
    calls=[];timeouts=[];sleeps=[];verifies=[];clock=[1000.]
    orig_run=subprocess.run
    def sleep(n):
        sleeps.append(n);clock[0]+=n
    g["time"]=types.SimpleNamespace(monotonic=lambda:clock[0], sleep=sleep)
    def verify(*a):
        verifies.append(1);clock[0]+=readback_delay
    g["verify"]=verify

    def fake_run(args,**kw):
        assert args[:3]==["aws","s3api","head-object"]
        assert args[args.index("--bucket")+1]=="synthetic" and args[args.index("--key")+1]=="no-object"
        assert kw.get("timeout") is not None
        t=kw.get("timeout")
        calls.append(t)
        if len(calls)>len(outcomes): raise AssertionError("unexpected HEAD attempt")
        kind=outcomes[len(calls)-1]
        attack={"ContentLength":250,"VersionId":"synthetic-v1","Metadata":{"run-id":"synthetic"},"ServerSideEncryption":"AES256","ObjectLockMode":"GOVERNANCE","ObjectLockRetainUntilDate":"2099-01-01T00:00:00Z"}
        if kind=="foreign": attack["Metadata"]["run-id"]="private-token"
        # Under the earlier size-only candidate the fake provider honors
        # --query; under metadata candidate returns JSON as requested.
        payload="250" if args[-3:-1]==["ContentLength","--output"] else json.dumps(attack)
        code=f"import time;time.sleep({0.7 if kind=='timeout' else 0});print({payload!r})"
        try:
            result=orig_run([sys.executable,"-c",code],capture_output=True,
                            text=kw.get("text",False),
                            **({} if t is None else {"timeout":float(t)/60}))
        except subprocess.TimeoutExpired:
            timeouts.append(len(calls));clock[0]+=t;raise
        clock[0]+=0.1
        return result

    g["capture_cli_metadata"]=lambda command,timeout:fake_run(command,capture_output=True,timeout=timeout)
    os.environ.update(S3_BUCKET_NAME="synthetic",AWS_REGION="synthetic",S3_ENDPOINT_URL="synthetic-not-an-endpoint")
    old=sys.argv;sys.argv=[source,"no-object","synthetic"]
    out,err=io.StringIO(),io.StringIO()
    try:
        try:
            with contextlib.redirect_stdout(out),contextlib.redirect_stderr(err):
                rc=entry()
            assert (rc,len(calls),len(verifies))==(expected_rc,expected_count,expected_verify), (rc,calls,verifies)
            assert bool(out.getvalue())==(rc==0)
            assert "private-token" not in err.getvalue()
            elapsed=clock[0]-1000-readback_delay*len(verifies)
            assert elapsed<=95.000001, elapsed
            assert all(t is not None and 0<t<=15.000001 for t in calls), calls
            if name in ("first-consumes-budget","second-all-timeouts"):
                assert 14.7<calls[-1]<15, calls
                assert len(timeouts)==5
            if name in ("first-timeout-recovers","second-timeout-recovers"):
                assert len(timeouts)==1 and sleeps==[2]
            if name=="readback-time-excluded":
                assert calls==[15,15],calls
            print(f"PASS {name}: exit={rc} attempts={len(calls)} timeouts={timeouts} backoff={sleeps} budget={elapsed:.3f}s last-timeout={calls[-1]:.3f}s verify={len(verifies)} receipt={bool(out.getvalue())}")
            return True
        except AssertionError as error:
            print(f"FAIL {name}: {error}")
            return False
    finally:
        sys.argv=old

if __name__=="__main__":
    source=sys.argv[1]
    result=[scenario(source,name) for name in CASES]
    print(f"{sum(result)}/{len(result)} paired HEAD budget cases PASS")
    sys.exit(0 if all(result) else 1)
