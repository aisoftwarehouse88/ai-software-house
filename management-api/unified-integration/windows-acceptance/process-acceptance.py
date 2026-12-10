"""Actual Windows parent/child/grandchild cancellation acceptance; no model calls.
Uses handles opened before termination, not PID existence after the fact.
"""
import sys, os, json, tempfile, subprocess, time, ctypes as C
from pathlib import Path


def child(folder, mode):
    folder=Path(folder)
    if mode=='leaf':
        (folder/'leaf.pid').write_text(str(os.getpid()),encoding='ascii');time.sleep(60);return
    p=subprocess.Popen([sys.executable,'-I',__file__,str(folder),'leaf'],close_fds=True)
    (folder/'child.pid').write_text(str(os.getpid()),encoding='ascii');p.wait(timeout=65)


def host(folder,wrapper):
    folder=Path(folder)
    p=subprocess.Popen([sys.executable,'-I',wrapper],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,close_fds=True)
    (folder/'wrapper.pid').write_text(str(p.pid),encoding='ascii')
    payload=dict(command=sys.executable,args=['-I',__file__,str(folder),'child'],cwd=str(folder),stdin='',timeoutMs=50000,maxBytes=1000,parentPid=os.getpid())
    p.stdin.write(json.dumps(payload).encode());p.stdin.close();p.wait(timeout=60)


def test(wrapper,kind):
    from ctypes import wintypes as W
    k=C.WinDLL('kernel32',use_last_error=True)
    k.OpenProcess.argtypes=[W.DWORD,W.BOOL,W.DWORD];k.OpenProcess.restype=W.HANDLE
    k.WaitForSingleObject.argtypes=[W.HANDLE,W.DWORD];k.WaitForSingleObject.restype=W.DWORD
    k.TerminateProcess.argtypes=[W.HANDLE,W.UINT];k.TerminateProcess.restype=W.BOOL
    k.CloseHandle.argtypes=[W.HANDLE];k.CloseHandle.restype=W.BOOL
    d=Path(tempfile.mkdtemp(prefix='ash-job-acceptance-'));handles={};p=None;clear=False
    try:
        p=subprocess.Popen([sys.executable,'-I',__file__,str(d),'host',wrapper],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,close_fds=True)
        deadline=time.monotonic()+12
        while time.monotonic()<deadline and p.poll() is None:
            for n in ('wrapper','child','leaf'):
                if n not in handles and (d/(n+'.pid')).exists():
                    try: pid=int((d/(n+'.pid')).read_text());h=k.OpenProcess(0x00100001,False,pid)
                    except (ValueError,OSError):continue
                    if h:handles[n]=h
            if len(handles)==3:break
            time.sleep(.05)
        if len(handles)!=3 or not all(k.WaitForSingleObject(h,0)==258 for h in handles.values()):return False
        if kind=='wrapper':
            if not k.TerminateProcess(handles['wrapper'],123):return False
        else:p.kill()
        clear=all(k.WaitForSingleObject(handles[n],5000)==0 for n in ('wrapper','child','leaf'))
        return clear
    finally:
        if p and p.poll() is None:p.kill()
        if p:
            try:p.wait(timeout=5)
            except subprocess.TimeoutExpired:clear=False
        # cleanup only exact processes opened during this test; never arbitrary PIDs
        for h in handles.values():
            if k.WaitForSingleObject(h,0)==258:k.TerminateProcess(h,124);k.WaitForSingleObject(h,5000)
            k.CloseHandle(h)
        if clear:
            for f in d.iterdir():f.unlink()
            d.rmdir()

if __name__=='__main__':
    if sys.platform!='win32':sys.exit(42)
    if len(sys.argv)>=3 and sys.argv[2] in ('child','leaf'):child(sys.argv[1],sys.argv[2])
    elif len(sys.argv)==4 and sys.argv[2]=='host':host(sys.argv[1],sys.argv[3])
    elif len(sys.argv)==2:
        try: print(json.dumps({'schema':1,'wrapperCancellation':test(sys.argv[1],'wrapper'),'parentTermination':test(sys.argv[1],'parent')},separators=(',',':')))
        except Exception:sys.exit(45)
    else:sys.exit(43)
