"""Unauthenticated startup configuration compatibility only. No account request, login, server, or inference.
No raw configuration, stderr, path, auth file content, or email is emitted.
The actual CLI may check managed startup requirements; successful parsing is not a security clearance.
"""
import sys, os, pathlib, stat, json, hashlib, subprocess, re
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('ash_account_probe',pathlib.Path(__file__).with_name('account-probe.py'))
probe=module_from_spec(spec);spec.loader.exec_module(probe)
CONFIG_PIN='3f126b1d992abf6b4563673e1e53fc5bf9a0f09fd8a3670e37a24e0f2ec16372'
KNOWN=('config','requirements','layers','status','warnings','errors','auth','requiresAuth','managedConfig','managedConfigStatus','startup','startupConfig','startupRequirements','source','schema','version','result','effectiveConfig')
CODES=('startup_json_observed','startup_not_json','startup_output_limit','startup_nonzero','startup_timeout','profile_invalid','startup_spawn_failed')
def report(code,keys=(),unknown=0):
    return {'schema':1,'stage':'startup','code':code,'knownKeys':list(keys),'unknownKeyCount':unknown,'managedEffectiveVerified':False,'loginAllowed':False}
def classify(raw,code):
    if len(raw)>65536:return report('startup_output_limit')
    if code!=0:return report('startup_nonzero')
    try:
        obj=json.loads(raw)
        if not isinstance(obj,dict):raise ValueError()
    except (ValueError,UnicodeError):return report('startup_not_json')
    return report('startup_json_observed',sorted(k for k in obj if k in KNOWN),sum(k not in KNOWN for k in obj))
def main():
    if sys.platform!='win32':return 42
    stage='profile'
    try:
        r=json.loads(sys.stdin.buffer.read(12001));assert set(r)=={'codexExecutable','profileHome','configPin'}
        exe=pathlib.Path(r['codexExecutable']);home=pathlib.Path(r['profileHome']);pin=r['configPin']
        base=pathlib.Path(os.environ['LOCALAPPDATA']).resolve()/'AI-Software-House'/'codex-profiles'
        if not exe.is_absolute() or exe.name.lower()!='codex.exe' or exe.resolve()!=exe or not home.is_absolute() or home.resolve()!=home or home.name!='home' or home.parent.parent!=base or not re.fullmatch(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}',home.parent.name):raise ValueError()
        if set(os.listdir(home))!={'config.toml'} or os.listdir(os.getcwd()):raise ValueError()
        c=home/'config.toml';s=c.lstat()
        if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or getattr(s,'st_file_attributes',0)&1024 or c.resolve()!=c or s.st_size>4096 or pin!=CONFIG_PIN or hashlib.sha256(c.read_bytes()).hexdigest()!=pin:raise ValueError()
        stage='spawn'
        cmd=[str(exe),'app-server','--print-startup-config','--strict-config','--disable','apps','--disable','hooks','--disable','plugins','--disable','fast_mode','--disable','remote_plugin']
        p=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,shell=False,close_fds=True,creationflags=subprocess.CREATE_NO_WINDOW,env=probe.profile_env(os.environ,str(home)))
        # Outer Job Object has a bounded deadline and verifies descendants clear.
        raw=p.stdout.read(65537)
        if len(raw)>65536:
            p.kill();p.wait(timeout=5);out=report('startup_output_limit')
        else:
            try:out=classify(raw,p.wait(timeout=5))
            except subprocess.TimeoutExpired:p.kill();p.wait(timeout=5);out=report('startup_timeout')
    except Exception:out=report('profile_invalid' if stage=='profile' else 'startup_spawn_failed')
    print(json.dumps(out,separators=(',',':')));return 0
if __name__=='__main__':sys.exit(main())
