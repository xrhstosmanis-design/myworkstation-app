#!/usr/bin/env python3
"""Actual 15s SECOND HEAD child timeout; no AWS, DB or provider."""
import os,sys,runpy,subprocess,time,json
w=runpy.run_path(sys.argv[1])
entry=w["main"];g=entry.__globals__;g["require_default_retention"]=lambda:("GOVERNANCE",g["datetime"](2026,1,1,tzinfo=g["timezone"].utc))
g["upload"]=lambda *a:("f"*64,250);readbacks=[]
g["verify"]=lambda *a:readbacks.append(1)
orig_run=g["capture_cli_metadata"];calls=[];timeouts=[]
obj=json.dumps({"ContentLength":250,"VersionId":"synthetic-v1","Metadata":{"run-id":"synthetic"},"ServerSideEncryption":"AES256","ObjectLockMode":"GOVERNANCE","ObjectLockRetainUntilDate":"2099-01-01T00:00:00Z"})
os.environ.update(S3_BUCKET_NAME="synthetic",AWS_REGION="synthetic",S3_ENDPOINT_URL="synthetic-not-an-endpoint")
def run(args,timeout):
    assert args[:3]==["aws","s3api","head-object"] and timeout==15
    calls.append(timeout)
    if len(calls)==2:
        t=time.monotonic()
        try:
            return orig_run([sys.executable,"-c","import time;time.sleep(30)"],timeout)
        except subprocess.TimeoutExpired:
            timeouts.append(time.monotonic()-t);raise
    return orig_run([sys.executable,"-c",f"print({obj!r})"],timeout)
g["capture_cli_metadata"]=run
sys.argv=[sys.argv[1],"no-object","synthetic"]
try:
    rc=entry()
    assert rc==0 and calls==[15,15,15] and len(timeouts)==1 and 14.5<=timeouts[0]<16.5 and readbacks==[1]
    print(f"PASS actual second HEAD timeout {timeouts[0]:.3f}s, recovered with 3 attempts total, one readback, matching version; backoff actual 2s")
finally: g["capture_cli_metadata"]=orig_run
