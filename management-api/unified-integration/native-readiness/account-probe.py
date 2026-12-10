"""Fixed read-only Codex app-server protocol. No login/logout, reset, purchase or inference.
Runs only as an internal child of the contained Windows capture; emits redacted fields.
The exact installed CLI 0.174.0 protocol/flags require Windows acceptance.
"""
import sys, os, json, subprocess, time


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


def main():
    if sys.platform!='win32': return 42
    request=json.loads(sys.stdin.buffer.read(12001))
    if set(request)!={'codexExecutable','expectedEmail'} or not os.path.isabs(request['codexExecutable']) or not isinstance(request['expectedEmail'],str) or len(request['expectedEmail'])>254: return 43
    # Fail if the pinned CLI rejects isolation flags; never retry with weaker configuration.
    cmd=[request['codexExecutable'],'--ignore-user-config','-c','forced_login_method="chatgpt"','-c','model_provider="openai"','app-server','--listen','stdio://']
    p=subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,shell=False,close_fds=True,creationflags=subprocess.CREATE_NO_WINDOW)
    def send(value):
        p.stdin.write((json.dumps(value,separators=(',',':'))+'\n').encode());p.stdin.flush()
    def response(id):
        for _ in range(80):
            line=p.stdout.readline(65537)
            if not line or len(line)>65536: raise ValueError('rpc_response_limit')
            v=json.loads(line)
            if not isinstance(v,dict): raise ValueError('invalid_rpc')
            if 'id' not in v and isinstance(v.get('method'),str): continue  # notification only
            if v.get('id')!=id or 'method' in v or 'error' in v or not isinstance(v.get('result'),dict): raise ValueError('rpc_response_denied')
            return v['result']
        raise ValueError('rpc_notification_limit')
    send({'id':1,'method':'initialize','params':{'clientInfo':{'name':'ash-readiness','version':'1.0.0'}}});response(1)
    send({'method':'initialized'})
    send({'id':2,'method':'account/read','params':{'refreshToken':False}});a=response(2)
    if not summarize(a,{},a,request['expectedEmail'],int(time.time()))['accountMatches']:
        p.stdin.close()
        if p.wait(timeout=5)!=0:return 44
        print(json.dumps(summarize(a,{},a,request['expectedEmail'],int(time.time())),separators=(',',':')));return 0
    send({'id':3,'method':'account/rateLimits/read','params':{}});l=response(3)
    send({'id':4,'method':'account/read','params':{'refreshToken':False}});b=response(4)
    p.stdin.close()
    # The outer Job Object enforces a hard timeout and checks all descendants.
    if p.wait(timeout=5)!=0: return 44
    out=summarize(a,l,b,request['expectedEmail'],int(time.time()));print(json.dumps(out,separators=(',',':')));return 0

if __name__=='__main__':
    try: sys.exit(main())
    except Exception: sys.exit(45)
