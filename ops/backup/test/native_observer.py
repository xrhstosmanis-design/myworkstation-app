"""Actual synthetic PG lock/observer query + candidate watchdog; no pg_dump/S3."""
import ctypes as C, ctypes.util, os, sys, pathlib, re, runpy, subprocess, threading, time, tempfile, signal
lib=C.CDLL(ctypes.util.find_library("pq"))
def f(name,restype,*argtypes):
    x=getattr(lib,name); x.restype=restype;x.argtypes=argtypes;return x
conn=f("PQconnectdb",C.c_void_p,C.c_char_p); status=f("PQstatus",C.c_int,C.c_void_p); err=f("PQerrorMessage",C.c_char_p,C.c_void_p)
execute=f("PQexec",C.c_void_p,C.c_void_p,C.c_char_p); rstatus=f("PQresultStatus",C.c_int,C.c_void_p); value=f("PQgetvalue",C.c_char_p,C.c_void_p,C.c_int,C.c_int); rows=f("PQntuples",C.c_int,C.c_void_p); clear=f("PQclear",None,C.c_void_p); finish=f("PQfinish",None,C.c_void_p)
class DB:
    def __init__(self, application_name):
        self.c=conn((os.environ['SYNTHETIC_DSN']+' application_name='+application_name).encode())
        assert status(self.c)==0,err(self.c)
    def sql(self,s):
        r=execute(self.c,s.encode())
        try:
            assert rstatus(r) in (1,2),err(self.c).decode()
            return value(r,0,0).decode() if rows(r)>0 else None
        finally:clear(r)
    def close(self):finish(self.c)
def child():
    db=DB('mws-dump-synthetic09')
    db.sql('BEGIN; LOCK TABLE fixture IN ACCESS SHARE MODE')
    sys.stdout.buffer.write(b'x'*2097152);sys.stdout.flush()
    time.sleep(20)
    db.close()
def waiter():
    db=DB('synthetic09-waiter')
    db.sql("SET statement_timeout='5s'; BEGIN; LOCK TABLE fixture IN ACCESS EXCLUSIVE MODE; ROLLBACK")
    db.close()
    print('waiter released')
def parent(source):
    text=pathlib.Path(source).read_text()
    raw=re.search(r'sql = f"""(.*?)"""',text,re.S).group(1).replace('{tag}','mws-dump-synthetic09')
    exact='\n'.join(raw.splitlines()[:-1])
    worker=runpy.run_path(source)
    db=DB('synthetic09-controller')
    assert db.sql('SELECT inet_server_addr()::text')=='127.0.0.1/32'
    print(db.sql('SELECT version()'),flush=True)
    db.sql('CREATE TABLE fixture (id int PRIMARY KEY,value text); INSERT INTO fixture VALUES (1,\'A\'),(2,\'B\')')
    observer=DB('synthetic09-observer')
    print('pre=',observer.sql(exact),flush=True); assert observer.sql(exact)=='ABSENT'
    rd,wr=os.pipe()
    class Observer:pass
    ob=Observer();ob.stdout=os.fdopen(rd,'rb',buffering=0)
    dump=writer=other=None
    evidence=[]
    with tempfile.TemporaryDirectory() as td:
        first=pathlib.Path(td)/'first'; receipt=pathlib.Path(td)/'receipt'
        try:
            dump=subprocess.Popen([sys.executable,__file__,'--dump'],stdout=subprocess.PIPE)
            writer=subprocess.Popen([sys.executable,'-c','import sys,pathlib;first,receipt=map(pathlib.Path,sys.argv[1:]);d=sys.stdin.buffer.read(65536);first.write_text(str(len(d)));remaining=sys.stdin.buffer.read();receipt.write_text(str(len(d)+len(remaining)))',str(first),str(receipt)],stdin=subprocess.PIPE)
            deadline=time.monotonic()+3
            while observer.sql(exact)!='RUNNING':
                assert time.monotonic()<deadline,'native lock not visible';time.sleep(.02)
            first_live=observer.sql(exact);second_live=observer.sql(exact)
            assert first_live==second_live=='RUNNING'
            os.write(wr,(first_live+'\n'+second_live+'\n').encode())
            def wait_and_observe():
                nonlocal other
                # Only launch native waiter after a real first chunk is received.
                deadline=time.monotonic()+3
                while not first.exists() and time.monotonic()<deadline:time.sleep(.015)
                if not first.exists():return
                assert first.read_text()=='65536'
                other=subprocess.Popen([sys.executable,__file__,'--waiter'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
                deadline=time.monotonic()+3
                seen=None
                while time.monotonic()<deadline:
                    seen=observer.sql(exact)
                    if seen=='BLOCKING':break
                    time.sleep(.015)
                evidence.append(seen)
                if seen=='BLOCKING':
                    os.write(wr,(second_live+'\n'+seen+'\n').encode())
            t=threading.Thread(target=wait_and_observe);t.start()
            try:
                worker['guarded_transfer'](ob,dump,writer)
                raise AssertionError('must not succeed')
            except worker['StoreLockConflict'] as e:
                print('typed_conflict=',str(e),flush=True)
            t.join(4);assert not t.is_alive() and evidence==['BLOCKING']
            assert other is not None
            out,stderr=other.communicate(timeout=6)
            assert other.returncode==0,(out,stderr)
            assert out.strip()==b'waiter released'
            assert dump.wait(timeout=2)!=0 and writer.wait(timeout=2)!=0
            assert not receipt.exists()
            deadline=time.monotonic()+2
            while observer.sql(exact)!='ABSENT':
                assert time.monotonic()<deadline;time.sleep(.02)
            assert db.sql("SELECT string_agg(id::text||value,',' ORDER BY id) FROM fixture")=='1A,2B'
            print('native=ABSENT->RUNNINGx2->BLOCKING->ABSENT; waiter released; fixture unchanged; partial receipt=false',flush=True)
        finally:
            for p in (dump,writer,other):
                if p and p.poll() is None:p.kill();p.wait(timeout=2)
            if 't' in locals():t.join(4)
            os.close(wr);ob.stdout.close();observer.close();db.close()
            if dump and dump.stdout:dump.stdout.close()
            if writer and writer.stdin and not writer.stdin.closed:writer.stdin.close()
if __name__=='__main__':
    assert os.environ['SYNTHETIC_DSN'].startswith('host=127.0.0.1 port=')
    if sys.argv[1]=='--dump':child()
    elif sys.argv[1]=='--waiter':waiter()
    else:parent(sys.argv[1])
