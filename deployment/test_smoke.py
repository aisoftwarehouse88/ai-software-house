import unittest
from smoke import check,preview,sha
BASE='https://deadbeef.ash-stillform-staging.pages.dev/'
class SmokeTests(unittest.TestCase):
    def test_preview(self): self.assertEqual(preview(BASE),BASE)
    def test_reject_wrong_host(self):
        for u in ('https://ash-stillform-staging.pages.dev/','https://staging.ash-stillform-staging.pages.dev/','https://deadbeef.ash-stillform-staging.pages.dev.evil.test/','http://deadbeef.ash-stillform-staging.pages.dev/'):
            with self.assertRaises(ValueError): preview(u)
    def test_good_html_redirect(self):
        self.assertEqual(check(BASE,{'about.html':sha(b'ok')},lambda *_:(200,BASE+'about',{'x-robots-tag':'noindex'},b'ok'))[0]['status'],'PASS')
    def test_wrong_bytes(self):
        self.assertEqual(check(BASE,{'app.js':sha(b'ok')},lambda *_:(200,BASE+'app.js',{},b'bad'))[0]['status'],'FAIL')
    def test_missing_noindex(self):
        self.assertEqual(check(BASE,{'index.html':sha(b'ok')},lambda *_:(200,BASE,{},b'ok'))[0]['status'],'FAIL')
    def test_wrong_route(self):
        self.assertEqual(check(BASE,{'about.html':sha(b'ok')},lambda *_:(200,BASE+'contact',{'x-robots-tag':'noindex'},b'ok'))[0]['status'],'FAIL')
if __name__=='__main__': unittest.main(verbosity=2)
