"""RC4.5 isolated ACL-only candidate. No CLI, provider, auth or networking code.
Run only after independent approval and external verification. No fallback path.
"""
import sys, os, json, time, threading, subprocess, ctypes as C
import pathlib, hashlib, stat, re, uuid, argparse, contextlib
from pathlib import Path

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
    k=C.WinDLL('kernel32',use_last_error=True,winmode=0x800)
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
    k=C.WinDLL('kernel32',use_last_error=True,winmode=0x800)
    k.OpenProcess.argtypes=[W.DWORD,W.BOOL,W.DWORD];k.OpenProcess.restype=W.HANDLE
    k.WaitForSingleObject.argtypes=[W.HANDLE,W.DWORD];k.WaitForSingleObject.restype=W.DWORD
    h=k.OpenProcess(0x00100000,False,expected) # SYNCHRONIZE only
    if not h or k.WaitForSingleObject(h,0)!=258: raise RuntimeError('parent_not_running')
    def watch():
        k.WaitForSingleObject(h,0xffffffff)
        os._exit(46) # last Job handle closes, contained children terminate
    threading.Thread(target=watch,daemon=True).start()


EXPECTED_FILES={'acl-only.py','windows-profile-security.ps1','previous-windows-evidence.json','README.txt','Start-ASH.bat','config.toml'}
PRIOR='d3b55b7e17d0ab17dff6a663e2152b0ffc1305c9e9c1c631b9ab21d28b43f12e'
PYTHON_PIN='03168c01b7b7491423350e82c26fee71f35b43694d1319d3c668bda6903a0c38'
GATES=('platform','teamRelease','tools','containment','processCancellation','version','login','chromium','firefox')
SHA=re.compile(r'^[a-f0-9]{64}$'); ID=re.compile(r'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')
CODES={'module_path','host_policy','known_folders','path_type','acl_invalid','acl_unsupported','unsafe_ancestor','managed_present','existing_attempt','inventory','local_check_failed','none'}
class Stop(Exception): pass
def require(ok,code):
    if not ok: raise Stop(code)
def sha(b): return hashlib.sha256(b).hexdigest()
def strict_json(raw):
    def pairs(items):
        out={}
        for k,v in items:
            require(k not in out,'report_invalid');out[k]=v
        return out
    def invalid_constant(_):raise Stop('report_invalid')
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=invalid_constant)
def plain(p,directory=False):
    p=Path(p); s=p.lstat()
    require(not s.st_file_attributes & 0x400 if hasattr(s,'st_file_attributes') else not stat.S_ISLNK(s.st_mode),'reparse_or_link')
    require((stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)) and not p.is_symlink(),'path_type')
    require(os.path.normcase(str(p.resolve(strict=True)))==os.path.normcase(str(p.absolute())),'path_alias')
    if not directory: require(s.st_nlink==1,'hard_link')
    return s
def identity(s): return (s.st_dev,s.st_ino,s.st_mode,s.st_size,s.st_mtime_ns,s.st_ctime_ns,s.st_nlink)
def digest(p,limit=512*1024*1024):
    s=plain(p); require(s.st_size<=limit,'file_limit'); h=hashlib.sha256(); n=0
    with open(p,'rb') as f:
        require(identity(s)==identity(os.fstat(f.fileno())),'file_changed')
        for b in iter(lambda:f.read(1024*1024),b''):
            n+=len(b); require(n<=limit and n<=s.st_size,'file_changed'); h.update(b)
        require(n==s.st_size and identity(s)==identity(os.fstat(f.fileno())),'file_changed')
    require(identity(s)==identity(plain(p)),'file_changed'); return h.hexdigest()
def verify_bundle(root,pin):
    require(SHA.fullmatch(pin),'manifest_pin'); root=Path(root); plain(root,True)
    mp=root/'package-manifest.json'; require(digest(mp,16384)==pin,'manifest_pin'); m=strict_json(mp.read_bytes())
    require(set(m)=={'schema','candidate','mode','startupAllowed','loginAllowed','providerProbeAllowed','modelDispatchAllowed','files'} and m['schema']==1 and m['candidate']=='RC4.5-ACL-only' and m['mode']=='ACL_ONLY_REVIEW_CANDIDATE' and all(m[x] is False for x in ['startupAllowed','loginAllowed','providerProbeAllowed','modelDispatchAllowed']),'manifest_schema')
    require(len(m['files'])==len(EXPECTED_FILES) and {f['name'] for f in m['files']}==EXPECTED_FILES,'manifest_inventory')
    require({p.name for p in root.iterdir()}==EXPECTED_FILES|{'package-manifest.json'},'package_inventory')
    for f in m['files']: require(set(f)=={'name','sha256'} and SHA.fullmatch(f['sha256']) and digest(root/f['name'],2*1024*1024)==f['sha256'],'payload_hash')
    require(digest(root/'previous-windows-evidence.json',20000)==PRIOR,'prior_evidence_hash')
    prior=strict_json((root/'previous-windows-evidence.json').read_bytes()); require(all(prior['readiness']['gates'][g]=='PASS' for g in GATES) and prior['modelDispatchAllowed'] is False,'prior_evidence_invalid')
    return {f['name']:f['sha256'] for f in m['files']}
def check_env(env):
    # Reject, do not silently remove preloads, policy overrides or alternate contexts.
    denied=re.compile(r'^(OPENAI_|CODEX_|AZURE_OPENAI_|ANTHROPIC_API_KEY|NODE_OPTIONS$|NODE_PATH$|PYTHON|PSExecutionPolicyPreference$|__COMPAT_LAYER$|COR_|CORECLR_|DOTNET_STARTUP_HOOKS$|COMPLUS_)',re.I)
    require(not any(v and denied.search(k) for k,v in env.items()),'alternate_or_host_environment')
KNOWN_FOLDERS={
    'LOCALAPPDATA':'F1B32785-6FBA-4FCF-9D55-7B8E7F157091',
    'USERPROFILE':'5E6C858F-0E22-4760-9AFE-EA3317B67173',
    'ProgramData':'62AB5D82-FDC1-4DC3-A9DD-070D1D495D97',
}
def os_known_folders():
    # Current token, DONT_VERIFY only: never KF_FLAG_CREATE or redirect folders.
    W,k,a,bind=native_api()
    shell=C.WinDLL('shell32',use_last_error=True,winmode=0x800)
    ole=C.WinDLL('ole32',use_last_error=True,winmode=0x800)
    class GUID(C.Structure):
        _fields_=[('data1',W.DWORD),('data2',W.WORD),('data3',W.WORD),('data4',C.c_ubyte*8)]
    get=bind(shell,'SHGetKnownFolderPath',C.c_long,[C.POINTER(GUID),W.DWORD,W.HANDLE,C.POINTER(C.c_void_p)])
    free=bind(ole,'CoTaskMemFree',None,[C.c_void_p]); out={}
    for name,value in KNOWN_FOLDERS.items():
        guid=GUID.from_buffer_copy(uuid.UUID(value).bytes_le); raw=C.c_void_p()
        try:
            require(get(C.byref(guid),0x4000,None,C.byref(raw))==0 and raw.value,'known_folders')
            out[name]=C.wstring_at(raw.value);require(bool(out[name]),'known_folders')
        finally:
            if raw.value:free(raw)
    return out

def match_known_folders(env,known):
    require(set(known)==set(KNOWN_FOLDERS),'known_folders')
    # Compare before touching an environment-supplied directory; no fallback.
    for key in KNOWN_FOLDERS:
        require(isinstance(env.get(key),str) and isinstance(known[key],str) and env[key] and known[key] and os.path.normcase(env[key])==os.path.normcase(known[key]),'known_folders')
    return {key:Path(known[key]) for key in KNOWN_FOLDERS}

def host_paths(env):
    check_env(env); p=match_known_folders(env,os_known_folders())
    W,k,_,bind=native_api(); getwin=bind(k,'GetWindowsDirectoryW',W.UINT,[W.LPWSTR,W.UINT]);getsys=bind(k,'GetSystemDirectoryW',W.UINT,[W.LPWSTR,W.UINT]);wb=C.create_unicode_buffer(32768);sb=C.create_unicode_buffer(32768)
    require(0<getwin(wb,len(wb))<len(wb) and 0<getsys(sb,len(sb))<len(sb),'local_path_required');p['SystemRoot']=Path(wb.value)
    require(os.path.normcase(env.get('SystemRoot',''))==os.path.normcase(wb.value) and os.path.normcase(str(p['SystemRoot']/'System32'))==os.path.normcase(sb.value),'local_path_required')
    drive_type=bind(k,'GetDriveTypeW',W.UINT,[W.LPCWSTR])
    for v in p.values():
        require(v.is_absolute() and v.drive and not str(v).startswith(chr(92)*2),'local_path_required')
        require(drive_type(str(Path(v.anchor)))==3,'local_path_required');plain(v,True)
    require(p['LOCALAPPDATA'].is_relative_to(p['USERPROFILE']) and p['LOCALAPPDATA']!=p['USERPROFILE'],'known_folders')
    ps=p['SystemRoot']/'System32'/'WindowsPowerShell'/'v1.0'/'powershell.exe'; plain(ps)
    e={k:str(v) for k,v in p.items()}; e.update({'WINDIR':str(p['SystemRoot']),'PATH':str(p['SystemRoot']/'System32')+';'+str(ps.parent),'PSModulePath':str(ps.parent/'Modules'),'TEMP':str(p['LOCALAPPDATA']),'TMP':str(p['LOCALAPPDATA']),'SystemDrive':p['SystemRoot'].drive})
    return p,ps,e

def absent(p):
    try:p.lstat();return False
    except FileNotFoundError:return True

def snapshot_history(root):
    # A bounded observation of one DB and state entry names, NOT all history/receipts.
    # No SQLite connection, no old lock acquisition. Check both sides of the read.
    state=root/'state'; db=state/'release-control.sqlite'
    def barriers():
        require(absent(root/'instance.lock'),'historical_lock_present')
        require(all(absent(state/('release-control.sqlite'+suffix)) for suffix in ('-wal','-shm','-journal')),'historical_sidecar_present')
    def names():
        out=[]
        for x in state.iterdir():
            require(len(out)<1000,'historical_inventory_limit');out.append(x.name)
        return tuple(sorted(out))
    def dirs():return (identity(plain(root,True)),identity(plain(state,True)))
    plain(root,True);require(absent(root/'instance.lock'),'historical_lock_present')
    first_dirs=dirs();barriers();first_names=names();first_db=identity(plain(db))
    value=digest(db)
    barriers();last_names=names();last_db=identity(plain(db));last_dirs=dirs();barriers()
    require(first_dirs==last_dirs and first_names==last_names and first_db==last_db,'historical_snapshot_unstable')
    # Directory metadata is sampled as well, to detect observed changes. Transient races remain possible.
    return (value,last_db,last_names,last_dirs)

def native_api():
    from ctypes import wintypes as W
    k=C.WinDLL('kernel32',use_last_error=True,winmode=0x800); a=C.WinDLL('advapi32',use_last_error=True,winmode=0x800)
    def bind(lib,name,restype,args):
        f=getattr(lib,name); f.restype=restype; f.argtypes=args;return f
    return W,k,a,bind

def create_private(p):
    """Atomic CreateDirectoryW with protected explicit DACL; never modify existing ACLs."""
    W,k,a,bind=native_api(); token=W.HANDLE(); sd=C.c_void_p(); sidstr=W.LPWSTR()
    close=bind(k,'CloseHandle',W.BOOL,[W.HANDLE]); free=bind(k,'LocalFree',W.HLOCAL,[W.HLOCAL]); current=bind(k,'GetCurrentProcess',W.HANDLE,[])
    op=bind(a,'OpenProcessToken',W.BOOL,[W.HANDLE,W.DWORD,C.POINTER(W.HANDLE)])
    get=bind(a,'GetTokenInformation',W.BOOL,[W.HANDLE,C.c_int,C.c_void_p,W.DWORD,C.POINTER(W.DWORD)])
    convert=bind(a,'ConvertSidToStringSidW',W.BOOL,[C.c_void_p,C.POINTER(W.LPWSTR)])
    tosd=bind(a,'ConvertStringSecurityDescriptorToSecurityDescriptorW',W.BOOL,[W.LPCWSTR,W.DWORD,C.POINTER(C.c_void_p),C.c_void_p])
    class SA(C.Structure): _fields_=[('nLength',W.DWORD),('lpSecurityDescriptor',C.c_void_p),('bInheritHandle',W.BOOL)]
    mkdir=bind(k,'CreateDirectoryW',W.BOOL,[W.LPCWSTR,C.POINTER(SA)])
    require(op(current(),8,C.byref(token)),'token_identity_failed')
    try:
        n=W.DWORD();get(token,1,None,0,C.byref(n));require(0<n.value<=65536,'token_identity_failed');buf=C.create_string_buffer(n.value)
        require(get(token,1,buf,n.value,C.byref(n)),'token_identity_failed');sid=C.cast(buf,C.POINTER(C.c_void_p))[0];require(convert(sid,C.byref(sidstr)),'token_identity_failed');s=sidstr.value
        require(re.fullmatch(r'S-1-(?:\d+-)*\d+',s),'token_identity_failed')
        require(tosd(f'O:{s}D:P(A;OICI;FA;;;{s})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)',1,C.byref(sd),None),'descriptor_failed')
        sec=SA(C.sizeof(SA),sd,False);require(mkdir(str(p),C.byref(sec)),'exclusive_directory_failed')
    finally:
        if sd.value:free(sd)
        if sidstr:free(C.cast(sidstr,C.c_void_p))
        close(token)
    plain(p,True)

@contextlib.contextmanager
def hold_directory(p):
    """Deny delete/rename while in use. Same SID/admin/compromised host are not isolated."""
    W,k,a,bind=native_api(); openh=bind(k,'CreateFileW',W.HANDLE,[W.LPCWSTR,W.DWORD,W.DWORD,C.c_void_p,W.DWORD,W.DWORD,W.HANDLE]);close=bind(k,'CloseHandle',W.BOOL,[W.HANDLE]);
    s=plain(p,True); require(s.st_ino!=0,'directory_identity_missing'); h=openh(str(p),0x80,3,None,3,0x02200000,None)
    require(h not in (None,C.c_void_p(-1).value),'directory_handle_failed')
    class Info(C.Structure): _fields_=[('attrs',W.DWORD),('created',W.FILETIME),('accessed',W.FILETIME),('written',W.FILETIME),('volume',W.DWORD),('sizeHigh',W.DWORD),('sizeLow',W.DWORD),('links',W.DWORD),('indexHigh',W.DWORD),('indexLow',W.DWORD)]
    getinfo=bind(k,'GetFileInformationByHandle',W.BOOL,[W.HANDLE,C.POINTER(Info)])
    def handle_id(handle):
        i=Info();require(getinfo(handle,C.byref(i)) and not i.attrs&0x400 and i.attrs&0x10,'directory_identity_missing');return (i.volume,i.indexHigh,i.indexLow)
    try:
        original=handle_id(h);require(original[1:]!=(0,0),'directory_identity_missing')
        def check():
            t=plain(p,True);require((s.st_dev,s.st_ino)==(t.st_dev,t.st_ino),'directory_substitution')
            second=openh(str(p),0x80,3,None,3,0x02200000,None);require(second not in (None,C.c_void_p(-1).value),'directory_handle_failed')
            try:require(handle_id(second)==original,'directory_substitution')
            finally:close(second)
        check();yield check;check()
    finally:close(h)

def no_extra_streams(p):
    W,k,a,bind=native_api()
    class Stream(C.Structure): _fields_=[('size',C.c_longlong),('name',W.WCHAR*296)]
    first=bind(k,'FindFirstStreamW',W.HANDLE,[W.LPCWSTR,C.c_int,C.POINTER(Stream),W.DWORD]); nxt=bind(k,'FindNextStreamW',W.BOOL,[W.HANDLE,C.POINTER(Stream)]); close=bind(k,'FindClose',W.BOOL,[W.HANDLE]); s=Stream(); h=first(str(p),0,C.byref(s),0)
    if h in (None,C.c_void_p(-1).value):require(C.get_last_error()==38,'stream_inspection_failed');return
    try:
        while True:
            require(s.name=='::$DATA','unexpected_stream')
            if not nxt(h,C.byref(s)):require(C.get_last_error()==38,'stream_inspection_failed');break
    finally:close(h)

def other_processes_clear():
    # Conservative executable-name snapshot. Does not prove exclusion of renamed/remote processes.
    W,k,a,bind=native_api()
    class Entry(C.Structure): _fields_=[('dwSize',W.DWORD),('cntUsage',W.DWORD),('pid',W.DWORD),('heap',C.c_size_t),('module',W.DWORD),('threads',W.DWORD),('parent',W.DWORD),('priority',W.LONG),('flags',W.DWORD),('exe',W.WCHAR*260)]
    take=bind(k,'CreateToolhelp32Snapshot',W.HANDLE,[W.DWORD,W.DWORD]); first=bind(k,'Process32FirstW',W.BOOL,[W.HANDLE,C.POINTER(Entry)]); nxt=bind(k,'Process32NextW',W.BOOL,[W.HANDLE,C.POINTER(Entry)]);close=bind(k,'CloseHandle',W.BOOL,[W.HANDLE]);h=take(2,0);require(h not in (None,C.c_void_p(-1).value),'process_snapshot_failed');e=Entry();e.dwSize=C.sizeof(e)
    try:
        require(first(h,C.byref(e)),'process_snapshot_failed')
        while True:
            require(e.pid==os.getpid() or not re.fullmatch(r'(?:codex(?:-.*)?|node|python(?:w|[0-9.]*)?|py|powershell|pwsh)\.exe',e.exe,re.I),'other_runner_observed')
            if not nxt(h,C.byref(e)):require(C.get_last_error()==18,'process_snapshot_failed');break
    finally:close(h)

# Only fixed PowerShell parser and -File requests can be constructed. No user command dispatch.
PARSER=r"""$ErrorActionPreference='Stop';$PSModuleAutoLoadingPreference='None';[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$t=$null;$e=$null;[void][System.Management.Automation.Language.Parser]::ParseFile($p,[ref]$t,[ref]$e);if(@($e).Count -eq 0){[Console]::Write('PARSED')}else{[Console]::Write('BLOCKED')}"""
def fixed_request(ps,helper,stage,attempt):
    import base64
    require(Path(ps).name.lower()=='powershell.exe' and Path(helper).name=='windows-profile-security.ps1' and ID.fullmatch(attempt),'request_invalid')
    args=['-NoLogo','-NoProfile','-NonInteractive']
    if stage=='parser':return [str(ps),*args,'-Command',PARSER],base64.b64encode(str(helper).encode())
    require(stage in {'parents','lease','empty','configured'},'stage_invalid');return [str(ps),*args,'-File',str(helper),'-Stage',stage,'-Attempt',attempt],b''
def parse_report(raw,stage):
    require(len(raw)<=8192,'report_limit'); r=strict_json(raw)
    require(set(r)=={'schema','stage','status','code','localPolicyPresenceClear','aclVerified'} and type(r['schema']) is int and r['schema']==1 and r['stage']==stage and r['status'] in {'PASS','BLOCKED'} and r['code'] in CODES and type(r['localPolicyPresenceClear']) is bool and type(r['aclVerified']) is bool,'report_invalid')
    require((r['status']=='PASS')==(r['code']=='none') and (r['status']=='PASS' and r['localPolicyPresenceClear'] and r['aclVerified']==(stage!='parents') or r['status']=='BLOCKED' and not r['aclVerified']),'report_invalid'); return r

def worker(root,pin,pspin,stage,attempt,parent):
    # Same pinned executable, isolated interpreter, no generic command argument.
    verify_bundle(root,pin); require(digest(Path(sys.executable))==PYTHON_PIN,'python_hash'); paths,ps,env=host_paths(os.environ);require(digest(ps)==pspin,'powershell_hash')
    accounting=enter_job();watch_parent(parent); cmd,data=fixed_request(ps,root/'windows-profile-security.ps1',stage,attempt)
    proc=subprocess.Popen(cmd,cwd=str(root),env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,shell=False,close_fds=True,creationflags=subprocess.CREATE_NO_WINDOW)
    bufs=[bytearray(),bytearray()]; bad=threading.Event();lock=threading.Lock()
    def read(f,i):
        try:
            for b in iter(lambda:f.read1(4096),b''):
                with lock:
                    if sum(map(len,bufs))+len(b)>8192:bad.set();return
                    bufs[i].extend(b)
        except Exception:bad.set()
    def send():
        try:proc.stdin.write(data);proc.stdin.close()
        except Exception:bad.set()
    threads=[threading.Thread(target=read,args=(proc.stdout,0),daemon=True),threading.Thread(target=read,args=(proc.stderr,1),daemon=True),threading.Thread(target=send,daemon=True)]
    for t in threads:t.start()
    deadline=time.monotonic()+30
    while time.monotonic()<deadline and not bad.is_set():
        if proc.poll() is not None and not any(t.is_alive() for t in threads):
            active,total=accounting();require(active==1 and total==2,'containment_uncertain')
            out={'stage':stage,'contained':True,'exitCode':proc.returncode,'stderrPresent':bool(bufs[1]),'report':None}
            if proc.returncode==0 and not bufs[1]:
                if stage=='parser':out['report']={'status':'PASS' if bufs[0]==b'PARSED' else 'BLOCKED'}
                else:out['report']=parse_report(bytes(bufs[0]),stage)
            proc.stdout.close();proc.stderr.close();print(json.dumps(out,separators=(',',':')),flush=True);return 0
        time.sleep(.02)
    return 44

def bounded_worker_capture(args,cwd,env,timeout=40,limit=8192,creationflags=0):
    # Bound the wrapper as well as the contained PowerShell child. No raw output on errors.
    proc=None;out=[bytearray(),bytearray()];bad=threading.Event();lock=threading.Lock();threads=[]
    def read(f,i):
        try:
            for data in iter(lambda:f.read1(4096),b''):
                with lock:
                    if sum(map(len,out))+len(data)>limit:bad.set();return
                    out[i].extend(data)
        except Exception:bad.set()
    try:
        proc=subprocess.Popen(args,cwd=str(cwd),env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,shell=False,close_fds=True,creationflags=creationflags)
        threads=[threading.Thread(target=read,args=(proc.stdout,0),daemon=True),threading.Thread(target=read,args=(proc.stderr,1),daemon=True)]
        for t in threads:t.start()
        deadline=time.monotonic()+timeout
        while time.monotonic()<deadline and not bad.is_set():
            if proc.poll() is not None and not any(t.is_alive() for t in threads):return proc.returncode,bytes(out[0]),bytes(out[1])
            time.sleep(.02)
        raise Stop('security_process_uncertain')
    except Exception:
        if proc is not None:
            try:proc.kill();proc.wait(timeout=2)
            except Exception:pass
            for t in threads:t.join(timeout=.2)
        raise Stop('security_process_uncertain')
    finally:
        if proc is not None:
            for i,f in enumerate((proc.stdout,proc.stderr)):
                # Avoid blocking on a still-active reader after uncertain cleanup.
                if len(threads)<=i or not threads[i].is_alive():f.close()

def run_stage(root,pin,pspin,stage,attempt,env):
    verify_bundle(root,pin);require(digest(Path(sys.executable))==PYTHON_PIN,'python_hash')
    args=[sys.executable,'-I','-S','-B',str(root/'acl-only.py'),'--worker',stage,'--manifest-sha256',pin,'--powershell-sha256',pspin,'--attempt',attempt,'--parent',str(os.getpid()),'--reviewed-host-attestation']
    code,stdout,stderr=bounded_worker_capture(args,root,env,creationflags=subprocess.CREATE_NO_WINDOW)
    require(code==0 and not stderr and len(stdout)<=8192,'security_process_uncertain');x=strict_json(stdout)
    require(set(x)=={'stage','contained','exitCode','stderrPresent','report'} and x['stage']==stage and x['contained'] is True and type(x['exitCode']) is int and type(x['stderrPresent']) is bool,'security_process_uncertain')
    if x['report'] is not None:
        if stage=='parser':require(x['report'] in ({'status':'PASS'},{'status':'BLOCKED'}),'report_invalid')
        else:parse_report(json.dumps(x['report']).encode(),stage)
    require(x['report'] is None or x['exitCode']==0 and not x['stderrPresent'],'report_invalid');return x

def base_report(pin):
    return {'schema':2,'candidate':'RC4.5-ACL-only','manifestSha256':pin,'status':'BLOCKED','reason':'not_started','priorEvidence':{'reportSha256':PRIOR,'gates':{g:'PREVIOUS_PASS' for g in GATES}},'stages':{},'attemptId':None,'knownFolderPreflight':'NOT_RUN','processSnapshots':{k:'NOT_RUN' for k in ('initial','preProvision','final')},'dbAndStateInventoryObservations':{k:'NOT_RUN' for k in ('initial','preProvision','final')},'historicalObservationScope':'SINGLE_DB_BYTES_METADATA_STATE_NAMES_DIRECTORY_METADATA_AND_LOCK_SIDECAR_SAMPLES','allReceiptContentsVerified':False,'historicalReconciliationVerified':False,'globalExclusionVerified':False,'leaseDisposition':'NOT_CREATED','testLeaseReleased':False,'testProfileEligibleForAuth':False,'effectiveManagedConfigurationVerified':False,'networkIsolationVerified':False,'startupAllowed':False,'loginAllowed':False,'providerProbeAllowed':False,'modelDispatchAllowed':False,'actualModelCalls':0,'extraSpendAuthorizedMYR':0,'providerCharges':None}
SAFE_REASONS={'manifest_pin','manifest_schema','manifest_inventory','package_inventory','payload_hash','prior_evidence_hash','prior_evidence_invalid','alternate_or_host_environment','local_path_required','historical_lock_present','historical_sidecar_present','historical_inventory_limit','python_hash','powershell_hash','token_identity_failed','descriptor_failed','exclusive_directory_failed','directory_identity_missing','directory_handle_failed','directory_substitution','unexpected_stream','stream_inspection_failed','other_runner_observed','process_snapshot_failed','security_process_uncertain','report_invalid','request_invalid','stage_invalid','file_limit','file_changed','reparse_or_link','path_type','path_alias','hard_link','operator_declined','historical_changed','inventory_changed','config_changed','stage_blocked','lease_changed','host_attestation_required','windows_required','isolated_python_required'}
SAFE_REASONS.update({'known_folders','historical_snapshot_unstable'})

def run_acl(root,pin,pspin,attestation,backend=None):
    # backend is test-only dependency injection, never accepted by CLI.
    b=backend or sys.modules[__name__]; report=base_report(pin); before=None
    def process_sample(label):
        try:b.other_processes_clear()
        except Exception as e:
            report['processSnapshots'][label]='BLOCKED' if isinstance(e,Stop) and str(e)=='other_runner_observed' else 'UNKNOWN';raise
        report['processSnapshots'][label]='CLEAR'
    def history_sample(label,history):
        try:
            value=b.snapshot_history(history)
            if before is not None:require(value==before,'historical_changed')
        except Exception as e:
            report['dbAndStateInventoryObservations'][label]='BLOCKED' if isinstance(e,Stop) and str(e) in {'historical_lock_present','historical_sidecar_present','historical_changed','historical_snapshot_unstable'} else 'UNKNOWN';raise
        report['dbAndStateInventoryObservations'][label]='OBSERVED' if before is None else 'MATCHED';return value
    try:
        require(attestation is True,'host_attestation_required'); pins=b.verify_bundle(root,pin)
        try:paths,ps,env=b.host_paths(os.environ)
        except Exception as e:
            report['knownFolderPreflight']='BLOCKED' if isinstance(e,Stop) else 'UNKNOWN';raise
        report['knownFolderPreflight']='NATIVE_MATCHED'
        require(b.digest(Path(sys.executable))==PYTHON_PIN,'python_hash');require(SHA.fullmatch(pspin) and b.digest(ps)==pspin,'powershell_hash')
        process_sample('initial')
        local=paths['LOCALAPPDATA'];history=paths['USERPROFILE']/'AI-Software-House'/'unified-v1-acceptance'
        attempt=str(uuid.uuid4()); report['attemptId']=attempt; target=local/('ASH-ACL-POC-'+attempt);home=target/'home'; lease=local/'ASH-ACL-POC-lease'
        def stage(name):
            result=b.run_stage(root,pin,pspin,name,attempt,env);require(set(result)=={'stage','contained','exitCode','stderrPresent','report'} and result['stage']==name and result['contained'] is True and type(result['exitCode']) is int and type(result['stderrPresent']) is bool,'report_invalid')
            if result['report'] is not None:
                if name=='parser':require(result['report'] in ({'status':'PASS'},{'status':'BLOCKED'}),'report_invalid')
                else:parse_report(json.dumps(result['report']).encode(),name)
            report['stages'][name]=result
            require(result['exitCode']==0 and not result['stderrPresent'] and result['report'] is not None and result['report']['status']=='PASS','stage_blocked')
        stage('parser');stage('parents') # includes OS folder consistency + exact history ancestor/DB metadata gate BEFORE reading history
        report['knownFolderPreflight']='PARENT_GATE_MATCHED'
        before=history_sample('initial',history)
        process_sample('preProvision');history_sample('preProvision',history)
        with b.hold_directory(local) as guard_local:
            report['leaseDisposition']='UNKNOWN_OR_PREEXISTING'
            b.create_private(lease);report['leaseDisposition']='RETAINED_UNCERTAIN'
            lease_identity=identity(b.plain(lease,True))
            with b.hold_directory(lease) as guard_lease:
                def check_lease():
                    guard_local();guard_lease();require(identity(b.plain(lease,True))==lease_identity and not list(lease.iterdir()),'lease_changed');b.no_extra_streams(lease)
                stage('lease');check_lease()
                b.create_private(target)
                with b.hold_directory(target) as guard_root:
                    b.create_private(home)
                    with b.hold_directory(home) as guard_home:
                        stage('empty');check_lease();guard_root();guard_home();require(not list(home.iterdir()) and {p.name for p in target.iterdir()}=={'home'},'inventory_changed')
                        config=(root/'config.toml').read_bytes();require(sha(config)==pins['config.toml'],'config_changed')
                        cfg=home/'config.toml'
                        with open(cfg,'xb') as f:f.write(config);f.flush();os.fsync(f.fileno())
                        b.no_extra_streams(target);b.no_extra_streams(home);b.no_extra_streams(cfg);require(b.digest(cfg)==pins['config.toml'],'config_changed')
                        stage('configured');check_lease();guard_root();guard_home();require({p.name for p in home.iterdir()}=={'config.toml'} and {p.name for p in target.iterdir()}=={'home'} and b.digest(cfg)==pins['config.toml'],'inventory_changed');b.no_extra_streams(target);b.no_extra_streams(home);b.no_extra_streams(cfg)
                        # Keep all new directory handles through final evidence. Samples, not global exclusion.
                        process_sample('final');history_sample('final',history);check_lease();guard_root();guard_home()
        # One-shot POC: even a verified lease is retained. No automatic delete by name or retry.
        report['leaseDisposition']='RETAINED_VERIFIED';report['status']='LOCAL_ACL_POC_OBSERVED';report['reason']='startup_and_independent_review_required'
    except Exception as e:
        report['reason']=str(e) if isinstance(e,Stop) and str(e) in SAFE_REASONS else 'local_acceptance_failed'
        # No fresh history read after an uncertain failure, no optimistic final state, no cleanup.
    return report

class SafeParser(argparse.ArgumentParser):
    def error(self,message):raise Stop('request_invalid')

def main():
    ap=SafeParser();g=ap.add_mutually_exclusive_group(required=True);g.add_argument('--verify-only',action='store_true');g.add_argument('--acl-only',action='store_true');g.add_argument('--worker',choices=['parser','parents','lease','empty','configured']);ap.add_argument('--manifest-sha256',required=True);ap.add_argument('--powershell-sha256');ap.add_argument('--attempt');ap.add_argument('--parent',type=int);ap.add_argument('--reviewed-host-attestation',action='store_true');a=ap.parse_args();root=Path(__file__).absolute().parent;pin=a.manifest_sha256
    require(sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode,'isolated_python_required');verify_bundle(root,pin)
    if a.verify_only:print('VERIFIED_ONLY '+pin);return 0
    require(sys.platform=='win32','windows_required');require(SHA.fullmatch(a.powershell_sha256 or ''),'powershell_hash')
    require(a.reviewed_host_attestation,'host_attestation_required')
    if a.worker:return worker(root,pin,a.powershell_sha256,a.worker,a.attempt,a.parent)
    require(input('Local no-credential ACL-only test; independent approval and trusted host verified? Type Y: ')=='Y','operator_declined')
    report=run_acl(root,pin,a.powershell_sha256,True);print(json.dumps(report,sort_keys=True,indent=2));return 2
if __name__=='__main__':
    try:sys.exit(main())
    except Exception as e:print('STOP: '+(str(e) if isinstance(e,Stop) and str(e) in SAFE_REASONS else 'local_acceptance_failed'));sys.exit(2)
