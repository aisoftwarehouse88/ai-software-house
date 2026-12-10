import unittest,tempfile,shutil,importlib.util,sys,os,contextlib,json,subprocess,zipfile,hashlib
from pathlib import Path
BASE=Path(__file__).parent
spec=importlib.util.spec_from_file_location('acl',BASE/'acl-only.py');m=importlib.util.module_from_spec(spec);sys.modules['acl']=m;spec.loader.exec_module(m)
P='a'*64; Q='b'*64; ID='01234567-89ab-4cde-8f00-123456789abc'
class Fake:
    def __init__(self,tmp):
        self.local=tmp/'local';self.local.mkdir();self.user=tmp/'user';self.user.mkdir();self.ps=tmp/'powershell.exe';self.calls=[];self.created=[];self.block=None;self.hook=None;self.changed=False;self.streamfail=False;self.guardfail=False;self.snapshotfail=False;self.active=False
    def verify_bundle(self,root,pin):return {'config.toml':m.sha((root/'config.toml').read_bytes())}
    def host_paths(self,env):return {'LOCALAPPDATA':self.local,'USERPROFILE':self.user},self.ps,{}
    def digest(self,p):return m.PYTHON_PIN if p==Path(sys.executable) else Q if p==self.ps else m.digest(p)
    def other_processes_clear(self):
        if self.active:raise m.Stop('other_runner_observed')
    def snapshot_history(self,root):return 'different' if self.changed else 'original'
    def create_private(self,p):
        try:p.mkdir()
        except FileExistsError:raise m.Stop('exclusive_directory_failed')
        self.created.append(p)
    def plain(self,p,directory=False):return m.plain(p,directory)
    @contextlib.contextmanager
    def hold_directory(self,p):
        st=p.stat()
        def check():
            if self.guardfail or p.stat().st_ino!=st.st_ino:raise m.Stop('directory_substitution')
        yield check;check()
    def no_extra_streams(self,p):
        if self.streamfail:raise m.Stop('unexpected_stream')
    def run_stage(self,root,pin,pspin,stage,attempt,env):
        self.calls.append(stage)
        if self.hook:self.hook(stage,attempt)
        if self.block==stage:return {'stage':stage,'contained':True,'exitCode':1,'stderrPresent':True,'report':None}
        report={'status':'PASS'} if stage=='parser' else {'schema':1,'stage':stage,'status':'PASS','code':'none','localPolicyPresenceClear':True,'aclVerified':stage!='parents'}
        return {'stage':stage,'contained':True,'exitCode':0,'stderrPresent':False,'report':report}
class Tests(unittest.TestCase):
    def setUp(self):self.t=tempfile.TemporaryDirectory();self.root=Path(self.t.name);self.f=Fake(self.root)
    def tearDown(self):self.t.cleanup()
    def run_case(self,approved=True):return m.run_acl(BASE,P,Q,approved,self.f)
    def test_success_local_fixture(self):
        r=self.run_case();self.assertEqual(r['status'],'LOCAL_ACL_POC_OBSERVED');self.assertEqual(self.f.calls,['parser','parents','empty','configured']);self.assertTrue(r['testLeaseReleased']);self.assertTrue(r['historicalSnapshotUnchanged']);self.assertFalse(r['testProfileEligibleForAuth']);self.assertFalse(r['networkIsolationVerified']);self.assertFalse(r['effectiveManagedConfigurationVerified']);self.assertEqual(len(list(self.f.local.iterdir())),1)
    def test_no_consent(self):self.assertEqual(self.run_case(False)['reason'],'host_attestation_required');self.assertFalse(self.f.calls)
    def test_parser_block_no_write(self):self.f.block='parser';self.assertEqual(self.run_case()['reason'],'stage_blocked');self.assertFalse(self.f.created)
    def test_helper_block_no_write(self):self.f.block='parents';self.assertEqual(self.run_case()['reason'],'stage_blocked');self.assertFalse(self.f.created)
    def test_active_process(self):self.f.active=True;self.assertEqual(self.run_case()['reason'],'other_runner_observed');self.assertFalse(self.f.created)
    def test_lease_exists(self):
        l=self.f.local/'ASH-ACL-POC-lease';l.mkdir();(l/'old').write_text('retain');self.assertEqual(self.run_case()['reason'],'exclusive_directory_failed');self.assertEqual((l/'old').read_text(),'retain')
    def test_attempt_exists(self):
        def h(s,a):
            if s=='parents':(self.f.local/('ASH-ACL-POC-'+a)).mkdir()
        self.f.hook=h;self.assertEqual(self.run_case()['reason'],'exclusive_directory_failed');self.assertTrue((self.f.local/'ASH-ACL-POC-lease').is_dir())
    def test_unexpected_inventory(self):
        def h(s,a):
            if s=='empty':(self.f.local/('ASH-ACL-POC-'+a)/'home'/'unexpected').write_text('x')
        self.f.hook=h;self.assertEqual(self.run_case()['reason'],'inventory_changed')
    def test_directory_substitution(self):self.f.guardfail=True;self.assertEqual(self.run_case()['reason'],'directory_substitution')
    def test_extra_stream(self):self.f.streamfail=True;self.assertEqual(self.run_case()['reason'],'unexpected_stream');self.assertTrue((self.f.local/'ASH-ACL-POC-lease').is_dir())
    def test_history_changed_before_write(self):
        self.f.hook=lambda s,a:setattr(self.f,'changed',True) if s=='parents' else None
        self.assertEqual(self.run_case()['reason'],'historical_changed');self.assertFalse(self.f.created)
    def test_history_changed_after_write(self):
        self.f.hook=lambda s,a:setattr(self.f,'changed',True) if s=='configured' else None
        r=self.run_case();self.assertEqual(r['reason'],'historical_changed');self.assertFalse(r['historicalSnapshotUnchanged']);self.assertFalse(r['testLeaseReleased'])
    def test_uncertain_capture_preserved(self):
        self.f.block='configured';r=self.run_case();self.assertEqual(r['status'],'BLOCKED');self.assertTrue((self.f.local/'ASH-ACL-POC-lease').is_dir())
    def test_config_changed(self):
        def h(s,a):
            if s=='configured':(self.f.local/('ASH-ACL-POC-'+a)/'home'/'config.toml').write_text('tamper')
        self.f.hook=h;self.assertEqual(self.run_case()['reason'],'inventory_changed')
    def test_hardlink(self):
        a=self.root/'a';a.write_text('x');os.link(a,self.root/'b');self.assertRaises(m.Stop,m.digest,a)
    def test_symlink(self):
        a=self.root/'a';a.write_text('x');(self.root/'b').symlink_to(a);self.assertRaises(m.Stop,m.digest,self.root/'b')
    def test_environment_denial(self):
        for k in ['CODEX_THREAD_ID','OPENAI_API_KEY','PSExecutionPolicyPreference','NODE_OPTIONS','PYTHONPATH','__COMPAT_LAYER','DOTNET_STARTUP_HOOKS']:
            with self.subTest(k=k):self.assertRaises(m.Stop,m.check_env,{k:'secret'})
        m.check_env({'SystemRoot':'safe','PATH':'safe'})
    def test_fixed_request(self):
        for stage in ['parser','parents','empty','configured']:
            cmd,_=m.fixed_request(Path('/os/powershell.exe'),Path('/pkg/windows-profile-security.ps1'),stage,ID);self.assertEqual(cmd[0],'/os/powershell.exe');self.assertIn('-Command' if stage=='parser' else '-File',cmd);self.assertNotIn('-ExecutionPolicy',cmd)
        self.assertRaises(m.Stop,m.fixed_request,Path('/os/codex.exe'),Path('/pkg/windows-profile-security.ps1'),'parents',ID);self.assertRaises(m.Stop,m.fixed_request,Path('/os/powershell.exe'),Path('/pkg/windows-profile-security.ps1'),'startup',ID)
    def test_report_rejects_raw_paths(self):
        x={'schema':1,'stage':'parents','status':'BLOCKED','code':'C:/secret/personal','localPolicyPresenceClear':False,'aclVerified':False};self.assertRaises(m.Stop,m.parse_report,json.dumps(x).encode(),'parents')
    def test_report_rejects_extra_fields(self):
        x={'schema':1,'stage':'parents','status':'PASS','code':'none','localPolicyPresenceClear':True,'aclVerified':False,'secret':'x'};self.assertRaises(m.Stop,m.parse_report,json.dumps(x).encode(),'parents')
    def test_report_rejects_false_pass(self):
        x={'schema':1,'stage':'configured','status':'PASS','code':'none','localPolicyPresenceClear':True,'aclVerified':False};self.assertRaises(m.Stop,m.parse_report,json.dumps(x).encode(),'configured')
    def test_duplicate_json_keys_rejected(self):
        self.assertRaises(m.Stop,m.strict_json,b'{"status":"BLOCKED","status":"PASS"}')
    def test_unexpected_exception_redaction(self):
        self.f.hook=lambda s,a: (_ for _ in ()).throw(RuntimeError('secret path x'));r=self.run_case();self.assertEqual(r['reason'],'local_acceptance_failed');self.assertNotIn('secret',json.dumps(r))
    def test_historical_snapshot_no_sqlite_write(self):
        h=self.root/'hist';h.mkdir();state=h/'state';state.mkdir();db=state/'release-control.sqlite';db.write_bytes(b'fixture');before=m.snapshot_history(h);self.assertEqual(before,m.snapshot_history(h));self.assertEqual(db.read_bytes(),b'fixture');(state/'release-control.sqlite-wal').write_bytes(b'old');self.assertRaises(m.Stop,m.snapshot_history,h);self.assertTrue((state/'release-control.sqlite-wal').exists())
    def test_historical_lock_preserved(self):
        h=self.root/'hist';h.mkdir();(h/'instance.lock').write_text('old');self.assertRaises(m.Stop,m.snapshot_history,h);self.assertEqual((h/'instance.lock').read_text(),'old')
    def test_safety_flags_on_block(self):
        r=self.run_case(False);self.assertTrue(all(r[k] is False for k in ['startupAllowed','loginAllowed','providerProbeAllowed','modelDispatchAllowed']));self.assertEqual(r['actualModelCalls'],0);self.assertIsNone(r['providerCharges'])
class Capture(unittest.TestCase):
    def test_bounded_actual_worker(self):
        code,out,err=m.bounded_worker_capture([sys.executable,'-I','-S','-B','-c','print("fixture")'],BASE,os.environ,timeout=3,limit=100)
        self.assertEqual((code,out,err),(0,b'fixture\n',b''))
    def test_worker_overflow(self):
        with self.assertRaisesRegex(m.Stop,'security_process_uncertain'):m.bounded_worker_capture([sys.executable,'-I','-S','-B','-c','print("x"*100000)'],BASE,os.environ,timeout=3,limit=100)
    def test_worker_timeout(self):
        with self.assertRaisesRegex(m.Stop,'security_process_uncertain'):m.bounded_worker_capture([sys.executable,'-I','-S','-B','-c','import time;time.sleep(10)'],BASE,os.environ,timeout=.1,limit=100)
    def test_fixed_host_block_reports(self):
        for reason in ['unsafe_ancestor','acl_unsupported','managed_present','host_policy']:
            with self.subTest(reason=reason):
                with tempfile.TemporaryDirectory() as d:
                    f=Fake(Path(d));old=f.run_stage
                    def stage(root,pin,pspin,s,a,e):
                        if s=='parents':return {'stage':s,'contained':True,'exitCode':0,'stderrPresent':False,'report':{'schema':1,'stage':s,'status':'BLOCKED','code':reason,'localPolicyPresenceClear':False,'aclVerified':False}}
                        return old(root,pin,pspin,s,a,e)
                    f.run_stage=stage;r=m.run_acl(BASE,P,Q,True,f);self.assertEqual(r['reason'],'stage_blocked');self.assertFalse(f.created)
class Package(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory();self.p=Path(self.t.name);self.z=self.p/'one.zip';self.z2=self.p/'two.zip';
        for z in [self.z,self.z2]:subprocess.run([sys.executable,str(BASE/'build.py'),str(BASE),str(z)],check=True,capture_output=True)
        self.d=self.p/'pkg';self.d.mkdir();zipfile.ZipFile(self.z).extractall(self.d);self.pin=m.sha((self.d/'package-manifest.json').read_bytes())
    def tearDown(self):self.t.cleanup()
    def test_reproducible_and_exact_inventory(self):self.assertEqual(self.z.read_bytes(),self.z2.read_bytes());self.assertEqual(set(zipfile.ZipFile(self.z).namelist()),m.EXPECTED_FILES|{'package-manifest.json'});self.assertEqual(len(m.verify_bundle(self.d,self.pin)),6)
    def test_tampered_helper(self):
        p=self.d/'windows-profile-security.ps1';p.write_bytes(p.read_bytes()+b'x');self.assertRaises(m.Stop,m.verify_bundle,self.d,self.pin)
    def test_no_startup_or_provider_payload(self):
        import ast
        tree=ast.parse((self.d/'acl-only.py').read_text());names={a.name.split('.')[0] for n in ast.walk(tree) if isinstance(n,ast.Import) for a in n.names};self.assertFalse(names & {'socket','urllib','requests','http','ssl','openai'});self.assertNotIn('startup-profile-probe.py',zipfile.ZipFile(self.z).namelist());self.assertNotIn('account-probe.py',zipfile.ZipFile(self.z).namelist());self.assertNotIn('live-controller.mjs',zipfile.ZipFile(self.z).namelist());self.assertNotIn('Unblock-File',(self.d/'windows-profile-security.ps1').read_text());self.assertNotIn('Set-ExecutionPolicy',(self.d/'windows-profile-security.ps1').read_text())
    def test_unexpected_executable(self):
        (self.d/'codex.exe').write_bytes(b'fake');self.assertRaises(m.Stop,m.verify_bundle,self.d,self.pin)
    def test_bad_pin(self):self.assertRaises(m.Stop,m.verify_bundle,self.d,'0'*64)
    def test_real_verify_only(self):
        r=subprocess.run([sys.executable,'-I','-S','-B',str(self.d/'acl-only.py'),'--verify-only','--manifest-sha256',self.pin],capture_output=True);self.assertEqual(r.returncode,0,r.stdout+r.stderr);self.assertIn(b'VERIFIED_ONLY',r.stdout)
    def test_no_raw_argument_echo(self):
        r=subprocess.run([sys.executable,'-I','-S','-B',str(self.d/'acl-only.py'),'--acl-only','--manifest-sha256',self.pin,'secret-token-value'],capture_output=True);self.assertEqual(r.returncode,2);self.assertNotIn(b'secret-token-value',r.stdout+r.stderr)
    def test_real_nonwindows_denied(self):
        r=subprocess.run([sys.executable,'-I','-S','-B',str(self.d/'acl-only.py'),'--acl-only','--manifest-sha256',self.pin],capture_output=True);self.assertEqual(r.returncode,2);self.assertIn(b'windows_required',r.stdout)
if __name__=='__main__':unittest.main(verbosity=2)
