import tempfile, unittest, shutil, json, subprocess, sys
from pathlib import Path
from bugfix_controller import *
FIX=Path(os.environ.get('ASH_FIXTURE_SITE',str(Path(__file__).resolve().parent.parent/'ash017_fixture'))).resolve()
RUNNER=Path(os.environ.get('ASH_QA_RUNNER',str(Path(__file__).resolve().parent.parent/'ash017_runner'/'qa_runner.py'))).resolve()

def report(status):
    err=['index.html: invalid anchor services.html#ash018-broken-anchor'] if status=='FAIL' else []
    tests=[{'name':'static','status':status,'detail':''}]
    return {'status':status,'counts':{k:int(k==status) for k in ('PASS','FAIL','BLOCKED','NOT_RUN')},'static':{'errors':err},'tests':tests}

class TestLoop(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory();self.out=Path(self.t.name);self.site=self.out/'site';shutil.copytree(FIX,self.site)
        self.original=snapshot(self.site);p=self.site/'index.html';p.write_bytes(p.read_bytes().replace(ORIGINAL.encode(),BAD.encode(),1))
    def tearDown(self): self.t.cleanup()
    def runloop(self, statuses, proposal=None, max_attempts=1):
        statuses=iter(statuses);return execute_loop(self.site,self.out,lambda i: (s:=next(statuses),report(s)),lambda *_: proposal or {'old':BAD,'new':ORIGINAL},max_attempts)
    def test_success_mock_adapters(self):
        r=self.runloop(['FAIL','PASS']);self.assertEqual(r['status'],'PASS');self.assertEqual(snapshot(self.site),self.original);self.assertEqual(r['repair_attempts'],1)
    def test_limit_mock_adapters(self):
        r=self.runloop(['FAIL','FAIL']);self.assertEqual(r['status'],'LIMIT');self.assertEqual(r['repair_attempts'],1)
    def test_blocked_no_repair(self):
        r=self.runloop(['BLOCKED']);self.assertEqual((r['status'],r['repair_attempts']),('BLOCKED',0))
    def test_invalid_patch(self):
        before=snapshot(self.site);r=self.runloop(['FAIL'],{'old':BAD,'new':'href="https://example.com"'});self.assertEqual(r['status'],'BLOCKED');self.assertEqual(snapshot(self.site),before)
    def test_out_of_scope_failure(self):
        r=report('FAIL');r['static']['errors']=['different failure'];out=execute_loop(self.site,self.out,lambda i:('FAIL',r),lambda *_:self.fail('must not invoke'),1);self.assertEqual((out['status'],out['repair_attempts']),('FAIL',0))
    def test_actual_static_QA(self):
        dest=self.out/'actual';p=subprocess.run([sys.executable,str(RUNNER),'--site',str(self.site),'--out',str(dest),'--mode','http'],capture_output=True,timeout=15);r=read_json(dest/'qa-report.json');self.assertEqual(qa_status(r,p.returncode,snapshot(self.site)),'FAIL');self.assertTrue(eligible(r));apply_patch(self.site,{'old':BAD,'new':ORIGINAL});self.assertEqual(snapshot(self.site),self.original)
    def test_reject_partial(self):
        r=self.runloop(['PARTIAL']);self.assertEqual((r['status'],r['repair_attempts']),('BLOCKED',0))
    def test_qa_evidence_mismatch(self):
        r=report('FAIL');r.update(schema='ASH-017-QA-0.1',mode='http',source_sha256={});self.assertRaises(ValueError,qa_status,r,1,snapshot(self.site))
if __name__=='__main__': unittest.main(verbosity=2)
