"""Offline deterministic smoke test for the fixture artifact only; no live model."""
import argparse, json, pathlib, hashlib
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('html');p.add_argument('--output',required=True);p.add_argument('--chromium',default='/usr/bin/chromium');a=p.parse_args()
f=pathlib.Path(a.html).resolve();o=pathlib.Path(a.output);o.mkdir(parents=True,exist_ok=True)
report={'scope':'fixture_only','sha256':hashlib.sha256(f.read_bytes()).hexdigest(),'checks':[]}
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=a.chromium,headless=True,args=['--no-sandbox'])
    for w,h in [(1440,900),(768,1024),(390,844)]:
        page=browser.new_page(viewport={'width':w,'height':h},device_scale_factor=1)
        errs=[];external=[]
        page.on('pageerror',lambda e:errs.append(str(e)))
        fixture_url='http://127.0.0.1:8000/fixture.html'
        def request(route):
            if route.request.url==fixture_url and route.request.is_navigation_request():
                route.fulfill(status=200,content_type='text/html; charset=utf-8',body=f.read_bytes())
            else:
                external.append(route.request.url);route.abort()
        page.route('**/*',request)
        page.goto(fixture_url,wait_until='load')
        checks={
            'no_horizontal_overflow':page.evaluate('document.documentElement.scrollWidth<=innerWidth'),
            'single_h1':page.locator('h1').count()==1,
            'four_sections':page.locator('main > section').count()==4,
            'section_headings':all(page.locator('#'+s+' h2').count()>0 for s in ['services','process','contact']),
            'internal_anchor_targets':page.evaluate("[...document.querySelectorAll('a[href]')].every(a=>a.getAttribute('href').startsWith('#')&&document.getElementById(a.getAttribute('href').slice(1)))"),
            'no_external_requests':not external,
            'no_page_errors':not errs,
        }
        page.locator('nav a[href="#contact"]').click();checks['navigation_click']=page.evaluate('location.hash')=='#contact'
        page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(o/f'{w}.png'),full_page=True)
        report['checks'].append({'width':w,'height':h,'results':checks});page.close()
    browser.close()
report['passed']=sum(sum(v is True for v in x['results'].values()) for x in report['checks']);report['total']=sum(len(x['results']) for x in report['checks']);report['status']='PASS' if report['passed']==report['total'] else 'FAIL';(o/'browser-report.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report));raise SystemExit(0 if report['status']=='PASS' else 1)
