import unittest,tempfile,shutil,importlib.util,sys,os,contextlib,json,subprocess,zipfile,hashlib
from pathlib import Path
from unittest.mock import patch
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
        r=self.run_case();self.assertEqual(r['status'],'LOCAL_ACL_POC_OBSERVED');self.assertEqual(self.f.calls,['parser','parents','lease','empty','configured']);self.assertFalse(r['testLeaseReleased']);self.assertEqual(r['leaseDisposition'],'RETAINED_VERIFIED');self.assertEqual(r['dbAndStateInventoryObservations']['final'],'MATCHED');self.assertFalse(r['testProfileEligibleForAuth']);self.assertFalse(r['networkIsolationVerified']);self.assertFalse(r['effectiveManagedConfigurationVerified']);self.assertEqual(len(list(self.f.local.iterdir())),2)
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
        old=self.f.snapshot_history; calls=[]
        def sample(h):
            calls.append(h)
            if len(calls)==2:self.f.changed=True
            return old(h)
        self.f.snapshot_history=sample
        self.assertEqual(self.run_case()['reason'],'historical_changed');self.assertFalse(self.f.created)
    def test_history_changed_after_write(self):
        self.f.hook=lambda s,a:setattr(self.f,'changed',True) if s=='configured' else None
        r=self.run_case();self.assertEqual(r['reason'],'historical_changed');self.assertEqual(r['dbAndStateInventoryObservations']['final'],'BLOCKED');self.assertFalse(r['testLeaseReleased'])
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
        for stage in ['parser','parents','lease','empty','configured']:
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
    def test_n1_final_process_conflict(self):
        self.f.hook=lambda s,a:setattr(self.f,'active',True) if s=='configured' else None
        r=self.run_case();self.assertEqual(r['reason'],'other_runner_observed');self.assertEqual(r['processSnapshots'],{'initial':'CLEAR','preProvision':'CLEAR','final':'BLOCKED'});self.assertEqual(r['dbAndStateInventoryObservations']['final'],'NOT_RUN');self.assertNotIn('processSnapshotClear',r);self.assertEqual(r['leaseDisposition'],'RETAINED_UNCERTAIN');self.assertTrue((self.f.local/'ASH-ACL-POC-lease').is_dir())
    def test_process_unknown_final(self):
        old=self.f.other_processes_clear
        def snap():
            if 'configured' in self.f.calls:raise m.Stop('process_snapshot_failed')
            old()
        self.f.other_processes_clear=snap;r=self.run_case();self.assertEqual(r['processSnapshots']['final'],'UNKNOWN');self.assertEqual(r['status'],'BLOCKED');self.assertFalse(r['testLeaseReleased'])
    def test_process_initial_and_intermediate_stop(self):
        self.f.active=True;r=self.run_case();self.assertEqual(r['processSnapshots'],{'initial':'BLOCKED','preProvision':'NOT_RUN','final':'NOT_RUN'});self.f.active=False
        self.f.hook=lambda s,a:setattr(self.f,'active',True) if s=='parents' else None
        r=self.run_case();self.assertEqual(r['processSnapshots'],{'initial':'CLEAR','preProvision':'BLOCKED','final':'NOT_RUN'});self.assertFalse(self.f.created)
    def test_n2_receipt_scope_explicit(self):
        h=self.root/'hist';h.mkdir();state=h/'state';state.mkdir();(state/'release-control.sqlite').write_bytes(b'db');receipt=state/'other-receipt.json';receipt.write_bytes(b'old');before=m.snapshot_history(h);receipt.write_bytes(b'new');self.assertEqual(before,m.snapshot_history(h));r=self.run_case();self.assertEqual(r['dbAndStateInventoryObservations']['final'],'MATCHED');self.assertFalse(r['allReceiptContentsVerified']);self.assertFalse(r['historicalReconciliationVerified']);self.assertFalse(r['globalExclusionVerified']);self.assertNotIn('historicalSnapshotUnchanged',r)
    def test_n3_lock_and_sidecar_during_digest(self):
        h=self.root/'hist';h.mkdir();state=h/'state';state.mkdir();db=state/'release-control.sqlite';db.write_bytes(b'db');old=m.digest
        for bad in [h/'instance.lock',*[state/('release-control.sqlite'+s) for s in ('-wal','-shm','-journal')]]:
            with self.subTest(name=bad.name):
                def changed(p):
                    v=old(p);bad.write_bytes(b'new');return v
                with patch.object(m,'digest',changed):
                    with self.assertRaisesRegex(m.Stop,'historical_(lock|sidecar)_present'):m.snapshot_history(h)
                self.assertEqual(bad.read_bytes(),b'new');bad.unlink() # synthetic fixture only
    def test_snapshot_inventory_changed_during_digest(self):
        h=self.root/'hist';h.mkdir();state=h/'state';state.mkdir();(state/'release-control.sqlite').write_bytes(b'db');old=m.digest
        def changed(p):v=old(p);(state/'new-receipt.json').write_bytes(b'fixture');return v
        with patch.object(m,'digest',changed),self.assertRaisesRegex(m.Stop,'historical_snapshot_unstable'):m.snapshot_history(h)
    def test_final_snapshot_lock_detected_and_retained(self):
        old=self.f.snapshot_history
        def sample(h):
            if 'configured' in self.f.calls:raise m.Stop('historical_lock_present')
            return old(h)
        self.f.snapshot_history=sample;r=self.run_case();self.assertEqual(r['reason'],'historical_lock_present');self.assertEqual(r['dbAndStateInventoryObservations']['final'],'BLOCKED');self.assertEqual(r['leaseDisposition'],'RETAINED_UNCERTAIN');self.assertFalse(r['testLeaseReleased'])
    def test_n4_lease_ads_checked_before_target(self):
        visited=[]
        def streams(p):
            visited.append(p.name)
            if p.name=='ASH-ACL-POC-lease':raise m.Stop('unexpected_stream')
        self.f.no_extra_streams=streams;r=self.run_case();self.assertEqual(r['reason'],'unexpected_stream');self.assertEqual(visited,['ASH-ACL-POC-lease']);self.assertEqual(len(self.f.created),1);self.assertEqual(r['leaseDisposition'],'RETAINED_UNCERTAIN')
    def test_lease_helper_block_retained(self):
        self.f.block='lease';r=self.run_case();self.assertEqual(r['status'],'BLOCKED');self.assertEqual(len(self.f.created),1);self.assertEqual(r['leaseDisposition'],'RETAINED_UNCERTAIN')
    def test_lease_metadata_and_inventory_changed(self):
        def hook(s,a):
            if s=='configured':(self.f.local/'ASH-ACL-POC-lease'/'changed').write_bytes(b'fixture')
        self.f.hook=hook;r=self.run_case();self.assertEqual(r['reason'],'lease_changed');self.assertEqual(r['leaseDisposition'],'RETAINED_UNCERTAIN');self.assertTrue((self.f.local/'ASH-ACL-POC-lease'/'changed').exists())
    def test_lease_metadata_changed_without_inventory(self):
        def hook(s,a):
            if s=='configured':
                lease=self.f.local/'ASH-ACL-POC-lease';st=lease.stat();os.utime(lease,ns=(st.st_atime_ns,st.st_mtime_ns+1000000000))
        self.f.hook=hook;r=self.run_case();self.assertEqual(r['reason'],'lease_changed');self.assertEqual(r['leaseDisposition'],'RETAINED_UNCERTAIN');self.assertTrue((self.f.local/'ASH-ACL-POC-lease').is_dir())
    def test_lease_identity_replacement(self):
        def hook(s,a):
            if s=='configured':
                lease=self.f.local/'ASH-ACL-POC-lease';lease.rename(self.f.local/'fixture-old-lease');lease.mkdir()
        self.f.hook=hook;r=self.run_case();self.assertEqual(r['reason'],'directory_substitution');self.assertEqual(r['leaseDisposition'],'RETAINED_UNCERTAIN');self.assertTrue((self.f.local/'fixture-old-lease').is_dir());self.assertTrue((self.f.local/'ASH-ACL-POC-lease').is_dir())
    def test_lease_retained_on_success_and_retry_blocked(self):
        self.assertEqual(self.run_case()['leaseDisposition'],'RETAINED_VERIFIED');r=self.run_case();self.assertEqual(r['status'],'BLOCKED');self.assertEqual(r['leaseDisposition'],'UNKNOWN_OR_PREEXISTING');self.assertTrue((self.f.local/'ASH-ACL-POC-lease').is_dir())
    def test_n5_history_after_parent_gate(self):
        events=[]; old=self.f.snapshot_history;stage=self.f.run_stage
        def ss(h):events.append('snapshot');return old(h)
        def st(root,pin,pspin,s,a,e):events.append(s);return stage(root,pin,pspin,s,a,e)
        self.f.snapshot_history=ss;self.f.run_stage=st;r=self.run_case();self.assertEqual(events,['parser','parents','snapshot','snapshot','lease','empty','configured','snapshot']);self.assertEqual(r['knownFolderPreflight'],'PARENT_GATE_MATCHED')
    def test_known_folder_mismatch_precedes_filesystem_probe(self):
        known={k:'/correct/'+k for k in m.KNOWN_FOLDERS};env=dict(known);env['USERPROFILE']='/wrong'
        with patch.object(m,'os_known_folders',return_value=known),patch.object(m,'plain',side_effect=AssertionError('unexpected path read')):
            with self.assertRaisesRegex(m.Stop,'known_folders'):m.host_paths(env)
        self.f.host_paths=lambda env:(_ for _ in ()).throw(m.Stop('known_folders'));self.f.snapshot_history=lambda h:(_ for _ in ()).throw(AssertionError('unexpected history read'))
        r=self.run_case();self.assertEqual(r['reason'],'known_folders');self.assertEqual(r['knownFolderPreflight'],'BLOCKED');self.assertFalse(self.f.calls);self.assertFalse(self.f.created)
    def test_parent_rejection_no_history_read(self):
        self.f.block='parents';self.f.snapshot_history=lambda h:(_ for _ in ()).throw(AssertionError('unexpected history read'));r=self.run_case();self.assertEqual(r['reason'],'stage_blocked');self.assertEqual(r['dbAndStateInventoryObservations']['initial'],'NOT_RUN');self.assertFalse(self.f.created)
    def test_helper_source_scope(self):
        raw=(BASE/'windows-profile-security.ps1').read_text();self.assertIn('checkAncestors $historyState',raw);self.assertIn("checkPath $leasePath $true $true",raw);self.assertIn("$Stage -eq 'lease'",raw);self.assertNotIn('Set-Acl',raw)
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
class EnumCompatibility(unittest.TestCase):
    def test_all_helper_enum_operands_are_explicit_integrals(self):
        s=(BASE/'windows-profile-security.ps1').read_text()
        for expr in ('[int]([IO.File]::GetAttributes($p)) -band [int][IO.FileAttributes]::ReparsePoint','[int]$attrs -band [int][IO.FileAttributes]::ReparsePoint','[int]$attrs -band [int][IO.FileAttributes]::Directory','[int]$ace.AceFlags -band [int][System.Security.AccessControl.AceFlags]::InheritOnly'):
            self.assertEqual(s.count(expr),1)
        self.assertNotIn('$ace.AceFlags -band [System.Security',s)
    def test_flag_truth_table(self):
        # Numeric semantics only; actual Windows PowerShell enum reproduction is separate evidence.
        for flags in range(256): self.assertEqual(bool(flags & 8),bool((flags >> 3) & 1))
        for attrs in (0,16,1024,1040,128,0x7fffffff):
            self.assertEqual(bool(attrs & 1024),bool((attrs >> 10)&1));self.assertEqual(bool(attrs&16),bool((attrs>>4)&1))
    def test_preflight_casts_and_candidate_pins(self):
        a=(BASE/'P02-A.txt').read_text();c=(BASE/'P02-C.txt').read_text()
        self.assertIn('[int]$di.Attributes -band [int][IO.FileAttributes]::ReparsePoint',a)
        self.assertIn('[int]$item.Attributes -band [int][IO.FileAttributes]::ReparsePoint',a)
        self.assertIn('[int]$x.Attributes -band [int][IO.FileAttributes]::ReparsePoint',c)
        self.assertIn('[int]$ace.AceFlags -band [int][System.Security.AccessControl.AceFlags]::InheritOnly',c)
        for f in m.EXPECTED_FILES|{'package-manifest.json'}: self.assertIn(m.sha((BASE/f).read_bytes()),c)
        self.assertIn('failureStage=$stage',c);self.assertIn("hostTrust='UNKNOWN'",c);self.assertNotIn('Unblock-File',c);self.assertNotIn('Set-ExecutionPolicy',c)
if __name__=='__main__':unittest.main(verbosity=2)
