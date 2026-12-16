#!/usr/bin/env python3
"""Synthetic local PostgreSQL: actual process holds lock, uploader spawn fails; no pg_dump or AWS executable."""
import os,pathlib,runpy,select,signal,subprocess,sys,tempfile,time
import ctypes as C, ctypes.util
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



def require_synthetic():
    assert os.environ.get('SYNTHETIC_DSN','').startswith('host=127.0.0.1 port=')


def producer(ignore_term):
    if ignore_term:
        signal.signal(signal.SIGTERM,signal.SIG_IGN)
    db=DB('synthetic09-cleanup-producer')
    db.sql('BEGIN; LOCK TABLE cleanup_fixture IN ACCESS SHARE MODE')
    print('ready',flush=True)
    time.sleep(20)
    db.close()


def waiter():
    db=DB('synthetic09-cleanup-waiter')
    try:
        db.sql("SET statement_timeout='5s'; BEGIN; LOCK TABLE cleanup_fixture IN ACCESS EXCLUSIVE MODE; ROLLBACK")
        print('waiter released',flush=True)
    finally:db.close()


def runner(source,go,ignore_term):
    worker=runpy.run_path(source)
    original=subprocess.Popen
    processes=[]
    def synthetic_popen(args,**kw):
        if args[0]=='pg_dump':
            child=original([sys.executable,__file__,'--producer',str(int(ignore_term))],stdout=subprocess.PIPE)
            processes.append(child)
            assert select.select([child.stdout],[],[],2)[0] and child.stdout.readline()==b'ready\n'
            print('locked',flush=True)
            return child
        if args[0]=='aws':
            deadline=time.monotonic()+3
            while not pathlib.Path(go).exists():
                assert time.monotonic()<deadline,'test gate missing';time.sleep(.02)
            raise FileNotFoundError('synthetic destination launcher unavailable')
        raise AssertionError('unexpected executable')
    subprocess.Popen=synthetic_popen
    try:
        try:worker['stream_upload']('s3://synthetic/no-upload',[],'synthetic', 'synthetic-no-database-uri',None)
        except FileNotFoundError:pass
        else:raise AssertionError('must not succeed')
        assert len(processes)==1 and processes[0].poll() is not None
        assert processes[0].stdout.closed
        print('producer stopped rc='+str(processes[0].returncode),flush=True)
    finally:subprocess.Popen=original


def run_case(db,source,ignore_term):
    p=q=None
    with tempfile.TemporaryDirectory() as td:
        go=pathlib.Path(td)/'go'
        try:
            p=subprocess.Popen([sys.executable,__file__,'--runner',source,str(go),str(int(ignore_term))],stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
            assert select.select([p.stdout],[],[],3)[0] and p.stdout.readline()==b'locked\n'
            q=subprocess.Popen([sys.executable,__file__,'--waiter'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
            deadline=time.monotonic()+2
            blocked=False
            while time.monotonic()<deadline:
                blocked=db.sql("SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name='synthetic09-cleanup-waiter' AND cardinality(pg_blocking_pids(pid))>0)::int")=='1'
                if blocked:break
                time.sleep(.02)
            assert blocked,'never observed actual blocked native waiter'
            start=time.monotonic();go.touch()
            try:out,err=p.communicate(timeout=3.5)
            except subprocess.TimeoutExpired:
                print(f'FAIL ignored_SIGTERM={ignore_term}: local producer and real native waiter remained blocked after launch failure; watchdog never started; runner exceeded 3.5s, harness externally kills only synthetic group',flush=True)
                return False
            elapsed=time.monotonic()-start
            assert p.returncode==0,(out,err)
            assert b'producer stopped' in out
            out2,err2=q.communicate(timeout=3)
            assert q.returncode==0 and out2.strip()==b'waiter released',(out2,err2)
            assert db.sql("SELECT count(*)::int FROM pg_stat_activity WHERE application_name='synthetic09-cleanup-producer'")=='0'
            assert db.sql('SELECT count(*)::int FROM cleanup_fixture')=='2'
            print(f'PASS ignored_SIGTERM={ignore_term}: {elapsed:.3f}s {out.strip().decode()}, native waiter released; rows unchanged; destination never launched',flush=True)
            return True
        finally:
            if p is not None and p.poll() is None:
                os.killpg(p.pid,signal.SIGKILL);p.communicate(timeout=2)
            if q is not None and q.poll() is None:
                q.kill();q.communicate(timeout=2)
            end=time.monotonic()+2
            while db.sql("SELECT count(*)::int FROM pg_stat_activity WHERE application_name IN ('synthetic09-cleanup-producer','synthetic09-cleanup-waiter')")!='0':
                assert time.monotonic()<end;time.sleep(.02)


def parent(source):
    db=DB('synthetic09-cleanup-controller')
    try:
        assert db.sql('SELECT inet_server_addr()::text')=='127.0.0.1/32'
        print(db.sql('SELECT version()'),flush=True)
        db.sql('CREATE TABLE cleanup_fixture(id int PRIMARY KEY); INSERT INTO cleanup_fixture VALUES (1),(2)')
        results=[run_case(db,source,False),run_case(db,source,True)]
        print(f'{sum(results)}/{len(results)} new native cleanup scenarios passed')
        return 0 if all(results) else 1
    finally:db.close()

if __name__=='__main__':
    require_synthetic()
    if sys.argv[1]=='--producer':producer(bool(int(sys.argv[2])))
    elif sys.argv[1]=='--waiter':waiter()
    elif sys.argv[1]=='--runner':runner(sys.argv[2],sys.argv[3],bool(int(sys.argv[4])))
    else:sys.exit(parent(sys.argv[1]))
