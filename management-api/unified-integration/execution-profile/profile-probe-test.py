import unittest,io,json,sys,time,os,subprocess,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('probe',pathlib.Path(__file__).with_name('account-probe.py'));p=module_from_spec(spec);spec.loader.exec_module(p)
NOW=1800000000;EMAIL='fixture@example.invalid';SECRET='SECRET_SENTINEL_NOT_REAL'
def cfg():return {'config':{'model_provider':'openai','forced_login_method':'chatgpt','cli_auth_credentials_store':'file','approval_policy':'never','sandbox_mode':'read-only','features':dict.fromkeys(('apps','hooks','plugins','fast_mode','remote_plugin'),False),'analytics':{'enabled':False}}}
def account(email=EMAIL):return {'account':{'type':'chatgpt','email':email,'planType':'plus'},'requiresOpenaiAuth':True}
def limits():
    b={'limitId':'codex','primary':{'usedPercent':20,'windowDurationMins':300,'resetsAt':NOW+60},'secondary':{'usedPercent':30,'windowDurationMins':10080,'resetsAt':NOW+1000},'credits':{'hasCredits':False,'unlimited':False,'balance':'0'},'rateLimitReachedType':None}
    return {'rateLimits':b,'rateLimitsByLimitId':{'codex':b}}
class Input(io.BytesIO):
    def close(self): self.saved=self.getvalue()
class Fake:
    def __init__(self,rows,code=0):self.stdin=Input();self.stdout=io.BytesIO(b''.join(json.dumps(x).encode()+b'\n' for x in rows));self.code=code
    def wait(self,timeout):return self.code
    def methods(self):return [json.loads(x)['method'] for x in self.stdin.saved.splitlines()]
def responses(c=None,a=None,l=None,b=None):return [{'id':1,'result':{}},{'id':2,'result':cfg() if c is None else c},{'id':3,'result':account() if a is None else a},{'id':4,'result':limits() if l is None else l},{'id':5,'result':account() if b is None else b}]
class Tests(unittest.TestCase):
    def run_fake(self,f):return p.run_protocol(f,EMAIL,lambda:NOW)
    def test_exact_read_only_protocol(self):
        f=Fake(responses());r=self.run_fake(f);self.assertEqual(r['code'],'ok');self.assertTrue(r['snapshot']['remainingSubscriptionObserved']);self.assertTrue(r['snapshot']['zeroCreditBalanceObserved']);self.assertFalse(r['eligible']);self.assertFalse(r['snapshot']['autoReloadOffVerified']);self.assertEqual(f.methods(),['initialize','initialized','config/read','account/read','account/rateLimits/read','account/read']);self.assertNotIn(EMAIL,json.dumps(r));self.assertNotIn('params',json.loads(f.stdin.saved.splitlines()[4]))
    def test_unsafe_config_blocks_before_account(self):
        for k in ['plugins','mcp_servers','notify','model_providers','openai_base_url']:
            with self.subTest(k=k):
                c=cfg();c['config'][k]={'secret':SECRET};f=Fake(responses(c=c));r=self.run_fake(f);self.assertEqual(r['code'],'effective_config_unverified');self.assertEqual(f.methods(),['initialize','initialized','config/read']);self.assertNotIn(SECRET,json.dumps(r))
    def test_missing_feature_denied(self):
        c=cfg();del c['config']['features']['hooks'];self.assertFalse(p.effective_config_ok(c))
    def test_identity_mismatch_stops_quota(self):
        f=Fake(responses(a=account('different@example.invalid')));r=self.run_fake(f);self.assertEqual(r['stage'],'account_before');self.assertEqual(r['code'],'account_mismatch');self.assertNotIn('account/rateLimits/read',f.methods())
    def test_identity_change_discards_snapshot(self):
        r=self.run_fake(Fake(responses(b=account('different@example.invalid'))));self.assertEqual(r['stage'],'account_after');self.assertIsNone(r['snapshot'])
    def test_missing_quota_or_credit_not_assumed(self):
        r=self.run_fake(Fake(responses(l={})));s=r['snapshot'];self.assertFalse(s['quotaSnapshotKnown']);self.assertFalse(s['zeroCreditBalanceObserved']);self.assertFalse(s['remainingSubscriptionObserved'])
    def test_mismatched_bucket_or_expired_reset(self):
        l=limits();l['rateLimitsByLimitId']={'other':l['rateLimits']};self.assertFalse(self.run_fake(Fake(responses(l=l)))['snapshot']['quotaSnapshotKnown']);l=limits();l['rateLimits']['primary']['resetsAt']=NOW-1;self.assertFalse(self.run_fake(Fake(responses(l=l)))['snapshot']['quotaSnapshotKnown'])
    def test_provider_errors_are_redacted(self):
        f=Fake(responses()[:3]+[{'id':4,'error':{'message':SECRET}}]);r=self.run_fake(f);self.assertEqual((r['stage'],r['code']),('quota','rpc_error'));self.assertNotIn(SECRET,json.dumps(r))
    def test_server_requests_rejected(self):
        f=Fake(responses()[:1]+[{'id':999,'method':'account/login/start','params':{'token':SECRET}}]);r=self.run_fake(f);self.assertEqual(r['code'],'rpc_unexpected');self.assertNotIn(SECRET,json.dumps(r))
    def test_eof_and_nonzero_exit(self):
        self.assertEqual(self.run_fake(Fake([]))['code'],'rpc_eof');self.assertEqual(self.run_fake(Fake(responses(),2))['code'],'process_exit')
    def test_environment_isolated(self):
        env=p.profile_env({'PATH':'trusted','CODEX_HOME':'personal','OPENAI_API_KEY':SECRET,'CODEX_ACCESS_TOKEN':SECRET,'HTTP_PROXY':SECRET,'USERPROFILE':'u'},'isolated');self.assertEqual(env,{'PATH':'trusted','USERPROFILE':'u','CODEX_HOME':'isolated'})
    def test_real_synthetic_stdio_process(self):
        # Actual local subprocess, no Codex binary, no network, no credentials.
        script='import sys,json\nrows='+repr(responses())+'\nfor line in sys.stdin:\n m=json.loads(line)\n if "id" in m: print(json.dumps(rows[m["id"]-1]),flush=True)'
        with subprocess.Popen([sys.executable,'-I','-c',script],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
            r=p.run_protocol(proc,EMAIL,lambda:NOW);self.assertEqual(r['code'],'ok');self.assertFalse(r['eligible'])
if __name__=='__main__':unittest.main(verbosity=2)
