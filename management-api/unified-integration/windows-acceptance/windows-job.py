"""Internal Windows process wrapper. Never invoked as a separate Founder runner.
Join a non-inheritable kill-on-close Job *before* spawning the child. No shell.
A timeout, overflow, failure or wrapper kill is UNCERTAIN; never implies usage known.
Windows implementation still requires actual OS acceptance before native activation.
"""
import sys, os, json, time, threading, subprocess, ctypes as C


def enter_job():
    from ctypes import wintypes as W
    class Basic(C.Structure):
        _fields_=[('PerProcessUserTimeLimit', C.c_longlong), ('PerJobUserTimeLimit', C.c_longlong), ('LimitFlags', W.DWORD), ('MinimumWorkingSetSize', C.c_size_t), ('MaximumWorkingSetSize', C.c_size_t), ('ActiveProcessLimit', W.DWORD), ('Affinity', C.c_size_t), ('PriorityClass', W.DWORD), ('SchedulingClass', W.DWORD)]
    class Io(C.Structure):
        _fields_=[(k,C.c_ulonglong) for k in ('ReadOperationCount','WriteOperationCount','OtherOperationCount','ReadTransferCount','WriteTransferCount','OtherTransferCount')]
    class Extended(C.Structure):
        _fields_=[('BasicLimitInformation',Basic),('IoInfo',Io),('ProcessMemoryLimit',C.c_size_t),('JobMemoryLimit',C.c_size_t),('PeakProcessMemoryUsed',C.c_size_t),('PeakJobMemoryUsed',C.c_size_t)]
    class Accounting(C.Structure):
        _fields_=[(k,C.c_longlong) for k in ('TotalUserTime','TotalKernelTime','ThisPeriodTotalUserTime','ThisPeriodTotalKernelTime')]+[(k,W.DWORD) for k in ('TotalPageFaultCount','TotalProcesses','ActiveProcesses','TotalTerminatedProcesses')]
    k=C.WinDLL('kernel32',use_last_error=True)
    def api(name,restype,args):
        fn=getattr(k,name);fn.restype=restype;fn.argtypes=args;return fn
    create=api('CreateJobObjectW',W.HANDLE,[C.c_void_p,W.LPCWSTR])
    setinfo=api('SetInformationJobObject',W.BOOL,[W.HANDLE,C.c_int,C.c_void_p,W.DWORD])
    sethandle=api('SetHandleInformation',W.BOOL,[W.HANDLE,W.DWORD,W.DWORD])
    current=api('GetCurrentProcess',W.HANDLE,[])
    assign=api('AssignProcessToJobObject',W.BOOL,[W.HANDLE,W.HANDLE])
    isin=api('IsProcessInJob',W.BOOL,[W.HANDLE,W.HANDLE,C.POINTER(W.BOOL)])
    query=api('QueryInformationJobObject',W.BOOL,[W.HANDLE,C.c_int,C.c_void_p,W.DWORD,C.c_void_p])
    def require(ok):
        if not ok: raise RuntimeError('job_containment_unavailable')
    h=create(None,None);require(h)
    require(sethandle(h,1,0))  # HANDLE_FLAG_INHERIT cleared
    limits=Extended();limits.BasicLimitInformation.LimitFlags=0x2000  # KILL_ON_JOB_CLOSE only, no breakaway
    require(setinfo(h,9,C.byref(limits),C.sizeof(limits)))
    require(assign(h,current()))
    yes=W.BOOL();require(isin(current(),h,C.byref(yes)) and yes.value)
    def accounting():
        info=Accounting();require(query(h,1,C.byref(info),C.sizeof(info),None));return info.ActiveProcesses,info.TotalProcesses
    require(accounting()[0]==1)
    # Intentionally retain the only non-inheritable handle until process exit.
    return accounting


def watch_parent(expected):
    from ctypes import wintypes as W
    if type(expected) is not int or expected<=0 or os.getppid()!=expected: raise RuntimeError('parent_identity_uncertain')
    k=C.WinDLL('kernel32',use_last_error=True)
    k.OpenProcess.argtypes=[W.DWORD,W.BOOL,W.DWORD];k.OpenProcess.restype=W.HANDLE
    k.WaitForSingleObject.argtypes=[W.HANDLE,W.DWORD];k.WaitForSingleObject.restype=W.DWORD
    h=k.OpenProcess(0x00100000,False,expected) # SYNCHRONIZE only
    if not h or k.WaitForSingleObject(h,0)!=258: raise RuntimeError('parent_not_running')
    def watch():
        k.WaitForSingleObject(h,0xffffffff)
        os._exit(46) # last Job handle closes, contained children terminate
    threading.Thread(target=watch,daemon=True).start()


def main():
    if sys.platform!='win32': return 42
    raw=sys.stdin.buffer.read(200001)
    if len(raw)>200000: return 43
    p=json.loads(raw)
    if set(p)!={'command','args','cwd','stdin','timeoutMs','maxBytes','parentPid'}: return 43
    if not os.path.isabs(p['command']) or not os.path.isabs(p['cwd']) or not isinstance(p['args'],list) or not all(isinstance(x,str) and '\0' not in x for x in p['args']): return 43
    if not isinstance(p['stdin'],str) or len(p['stdin'].encode())>100000 or not 1000<=p['timeoutMs']<=180000 or not 1000<=p['maxBytes']<=600000: return 43
    accounting=enter_job()  # failure here MUST precede child creation
    watch_parent(p['parentPid'])
    proc=subprocess.Popen([p['command'],*p['args']],cwd=p['cwd'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,shell=False,close_fds=True,creationflags=subprocess.CREATE_NO_WINDOW)
    data=[bytearray(),bytearray()];lock=threading.Lock();bad=threading.Event()
    def read(pipe,i):
        try:
            while True:
                b=pipe.read1(8192)
                if not b: break
                with lock:
                    if sum(map(len,data))+len(b)>p['maxBytes']: bad.set();return
                    data[i].extend(b)
        except Exception: bad.set()
    def send():
        try: proc.stdin.write(p['stdin'].encode());proc.stdin.close()
        except Exception: bad.set()
    threads=[threading.Thread(target=read,args=(proc.stdout,0),daemon=True),threading.Thread(target=read,args=(proc.stderr,1),daemon=True),threading.Thread(target=send,daemon=True)]
    for t in threads:t.start()
    deadline=time.monotonic()+p['timeoutMs']/1000
    while time.monotonic()<deadline and not bad.is_set():
        if proc.poll() is not None and not any(t.is_alive() for t in threads):
            active,total=accounting()
            if active==1 and total>=2:
                result={'schema':1,'contained':True,'descendantsClear':True,'code':proc.returncode,'stdout':data[0].decode('utf-8','strict'),'stderr':data[1].decode('utf-8','strict'),'processCount':total}
                sys.stdout.write(json.dumps(result,ensure_ascii=True,separators=(',',':')));sys.stdout.flush();return 0
        time.sleep(.02)
    # Closing the job on wrapper termination is the cleanup mechanism. The parent
    # cannot infer verified cleanup/usage from a timeout, kill or missing result.
    return 44

if __name__=='__main__':
    try: code=main()
    except Exception: code=45
    os._exit(code)
