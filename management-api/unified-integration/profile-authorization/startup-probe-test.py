import unittest,json,os,pathlib,sys
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('startup',pathlib.Path(os.environ['ASH_AUTH_RUNTIME'])/'startup-profile-probe.py');p=module_from_spec(spec);spec.loader.exec_module(p)
class Tests(unittest.TestCase):
    def test_only_known_shape_not_values(self):
        r=p.classify(json.dumps({'requirements':{'token':'secret_sentinel'},'secret_key_sentinel':'secret_value_sentinel'}).encode(),0)
        self.assertEqual(r['knownKeys'],['requirements']);self.assertEqual(r['unknownKeyCount'],1);self.assertFalse(r['loginAllowed']);self.assertFalse(r['managedEffectiveVerified']);self.assertNotIn('sentinel',json.dumps(r))
    def test_invalid_json_never_passes(self):self.assertEqual(p.classify(b'invalid',0)['code'],'startup_not_json')
    def test_nonzero_never_passes(self):self.assertEqual(p.classify(b'{}',2)['code'],'startup_nonzero')
    def test_output_limit(self):self.assertEqual(p.classify(b'x'*65537,0)['code'],'startup_output_limit')
    def test_no_raw_auth_or_path(self):self.assertNotIn('secret',json.dumps(p.classify(b'{"auth":"secret"}',0)))
if __name__=='__main__':unittest.main(verbosity=2)
