"""Fixed read-only Codex app-server protocol. No login/logout, reset, purchase or inference.
Runs only as an internal child of the contained Windows capture; emits redacted fields.
The exact installed CLI 0.174.0 protocol/flags require Windows acceptance.
"""
import sys, os, json, subprocess, time, re, pathlib, hashlib, stat


def summarize(account, limits, account_after, expected_email, now):
    a=account.get('account') if isinstance(account,dict) else None
    b=account_after.get('account') if isinstance(account_after,dict) else None
    identity=bool(isinstance(a,dict) and a==b and a.get('type')=='chatgpt' and isinstance(a.get('email'),str) and a['email'].casefold()==expected_email.casefold() and account.get('requiresOpenaiAuth') is True and account_after.get('requiresOpenaiAuth') is True)
    snapshot=limits.get('rateLimits') if isinstance(limits,dict) else None
    if not isinstance(snapshot,dict): snapshot={}
    by=limits.get('rateLimitsByLimitId') if isinstance(limits,dict) else None
    # If provider supplies a per-limit catalogue, require the codex entry and exact agreement.
    bucket=bool((snapshot.get('limitId')=='codex' or isinstance(by,dict) and by.get('codex')==snapshot) and (by is None or isinstance(by,dict) and by.get('codex')==snapshot) and snapshot.get('limitId') in (None,'codex'))
    def window(name,mins):
        v=snapshot.get(name)
        if not isinstance(v,dict): return None
        used, duration, reset=v.get('usedPercent'),v.get('windowDurationMins'),v.get('resetsAt')
        if type(used) not in (int,float) or not 0<=used<=100 or duration!=mins or type(reset) is not int or not now<reset<=now+mins*60+300: return None
        return {'usedPercent':used,'windowDurationMins':mins,'resetsAt':reset}
    primary,secondary=window('primary',300),window('secondary',10080)
    c=snapshot.get('credits'); zero=bool(identity and bucket and isinstance(c,dict) and c.get('hasCredits') is False and c.get('unlimited') is False and c.get('balance') in ('0','0.0','0.00'))
    reached=snapshot.get('rateLimitReachedType'); blocked=snapshot.get('spendControlReached')
    remaining=bool(identity and bucket and primary and secondary and primary['usedPercent']<100 and secondary['usedPercent']<100 and reached is None and blocked is not True)
    # The documented rate-limit response is NOT proof that auto-reload is off.
    # Do not turn a provider read or an operator assertion into a billing guarantee.
    return {'schema':1,'accountMatches':identity,'quotaSnapshotKnown':bool(identity and bucket and primary and secondary),'remainingSubscriptionObserved':remaining,'zeroCreditBalanceObserved':zero,'autoReloadOffVerified':False,'primary':primary if identity and bucket else None,'secondary':secondary if identity and bucket else None,'eligible':False,'observedAt':now}


# All exported errors are fixed codes, never CLI stderr, RPC errors, paths or emails.
class ProbeFailure(Exception):
    pass

STAGES={'profile','spawn','initialize','config','account_before','quota','account_after','shutdown','complete'}
CODES={'profile_invalid','spawn_failed','rpc_eof','rpc_invalid','rpc_error','rpc_unexpected','rpc_limit','effective_config_unverified','account_mismatch','process_exit','process_timeout','internal_error','ok'}

def diagnostic(stage,code):
    assert stage in STAGES and code in CODES
    return {'schema':2,'stage':stage,'code':code,'snapshot':None,'eligible':False}

def effective_config_ok(result):
    c=result.get('config') if isinstance(result,dict) else None
    if not isinstance(c,dict):return False
    required={'model_provider':'openai','forced_login_method':'chatgpt','cli_auth_credentials_store':'file','approval_policy':'never','sandbox_mode':'read-only'}
    if any(c.get(k)!=v for k,v in required.items()):return False
    f=c.get('features')
    if not isinstance(f,dict) or any(f.get(k) is not False for k in ('apps','hooks','plugins','fast_mode','remote_plugin')):return False
    if any(c.get(k) not in (None,{},[],False) for k in ('mcp_servers','plugins','marketplaces','hooks','notify','model_providers','openai_base_url','chatgpt_base_url','profile','profiles','apps','model_instructions_file','developer_instructions','instructions','experimental_realtime_ws_base_url')):return False
    if not isinstance(c.get('analytics'),dict) or c['analytics'].get('enabled') is not False:return False
    return True

class Rpc:
    def __init__(self,p): self.p=p
    def send(self,value):
        self.p.stdin.write((json.dumps(value,separators=(',',':'))+'\n').encode());self.p.stdin.flush()
    def request(self,id,method,params=None):
        # No caller-supplied method, no model or mutation methods.
        if (id,method) not in ((1,'initialize'),(2,'config/read'),(3,'account/read'),(4,'account/rateLimits/read'),(5,'account/read')):raise ProbeFailure('rpc_unexpected')
        v={'id':id,'method':method}
        if params is not None:v['params']=params
        self.send(v)
        for _ in range(80):
            raw=self.p.stdout.readline(65537)
            if not raw:raise ProbeFailure('rpc_eof')
            if len(raw)>65536:raise ProbeFailure('rpc_limit')
            try:r=json.loads(raw)
            except (ValueError,UnicodeError):raise ProbeFailure('rpc_invalid')
            if not isinstance(r,dict):raise ProbeFailure('rpc_invalid')
            if 'id' not in r and isinstance(r.get('method'),str):continue
            if r.get('id')!=id or 'method' in r:raise ProbeFailure('rpc_unexpected')
            if 'error' in r:raise ProbeFailure('rpc_error')
            if not isinstance(r.get('result'),dict):raise ProbeFailure('rpc_invalid')
            return r['result']
        raise ProbeFailure('rpc_limit')

def run_protocol(p,expected_email,now=time.time):
    stage='initialize';rpc=Rpc(p);result=None
    try:
        rpc.request(1,'initialize',{'clientInfo':{'name':'ash-readiness','version':'1.1.0'}});rpc.send({'method':'initialized'})
        stage='config';c=rpc.request(2,'config/read',{'includeLayers':False})
        if not effective_config_ok(c):raise ProbeFailure('effective_config_unverified')
        stage='account_before';a=rpc.request(3,'account/read',{'refreshToken':False})
        if not summarize(a,{},a,expected_email,int(now()))['accountMatches']:raise ProbeFailure('account_mismatch')
        stage='quota';l=rpc.request(4,'account/rateLimits/read')  # documented no params
        stage='account_after';b=rpc.request(5,'account/read',{'refreshToken':False})
        snapshot=summarize(a,l,b,expected_email,int(now()))
        if not snapshot['accountMatches']:raise ProbeFailure('account_mismatch')
        result={'schema':2,'stage':'complete','code':'ok','snapshot':snapshot,'eligible':False}
    except ProbeFailure as e:result=diagnostic(stage,str(e))
    except Exception:result=diagnostic(stage,'internal_error')
    try:
        p.stdin.close()
        if p.wait(timeout=5)!=0:
            # Preserve earlier stage if startup failed; never certify partial results.
            if result['code']=='ok':result=diagnostic('shutdown','process_exit')
    except subprocess.TimeoutExpired:
        return diagnostic('shutdown','process_timeout') # outer Job Object ensures cleanup or UNCERTAIN
    except Exception:return diagnostic('shutdown','internal_error')
    return result

def profile_env(env,home):
    allowed=re.compile(r'^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|HOME|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|USERNAME|USER|LOGNAME|LANG|LC_.*|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|OS)$',re.I)
    return {**{k:v for k,v in env.items() if allowed.fullmatch(k)},'CODEX_HOME':home}

def main():
    # Only called from verified new runtime; old two-field request fails closed.
    if sys.platform!='win32':return 42
    stage='profile'
    try:
        r=json.loads(sys.stdin.buffer.read(12001))
        if set(r)!={'codexExecutable','expectedEmail','profileHome','configPin'}:raise ValueError()
        exe=r['codexExecutable'];home=pathlib.Path(r['profileHome']);email=r['expectedEmail'];pin=r['configPin']
        if not os.path.isabs(exe) or os.path.basename(exe).lower()!='codex.exe' or not home.is_absolute() or home.resolve()!=home or home.name!='home' or not isinstance(email,str) or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email) or len(email)>254 or pin!= '3f126b1d992abf6b4563673e1e53fc5bf9a0f09fd8a3670e37a24e0f2ec16372':raise ValueError()
        local=pathlib.Path(os.environ['LOCALAPPDATA']).resolve();base=local/'AI-Software-House'/'codex-profiles'
        if home.parent.parent!=base or not re.fullmatch(r'[a-f0-9-]{36}',home.parent.name):raise ValueError()
        config=home/'config.toml';s=config.lstat()
        if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or config.resolve()!=config or s.st_size>4096 or hashlib.sha256(config.read_bytes()).hexdigest()!=pin:raise ValueError()
        # Clean cwd provided by containing service, never the user's repo.
        if os.listdir(os.getcwd()):raise ValueError()
        cmd=[exe,'app-server','--listen','stdio://','--strict-config','--disable','apps','--disable','hooks','--disable','plugins','--disable','fast_mode','--disable','remote_plugin']
        stage='spawn';p=subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,shell=False,close_fds=True,creationflags=subprocess.CREATE_NO_WINDOW,env=profile_env(os.environ,str(home)))
        out=run_protocol(p,email)
    except Exception:out=diagnostic(stage,'profile_invalid' if stage=='profile' else 'spawn_failed')
    print(json.dumps(out,separators=(',',':')));return 0

if __name__=='__main__':sys.exit(main())
