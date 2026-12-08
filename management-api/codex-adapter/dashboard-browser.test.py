from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import Popen,PIPE
from playwright.sync_api import sync_playwright,expect
import requests,json,re
root=Path(__file__).parent
checks=[]
with TemporaryDirectory(prefix='ash-ui-') as tmp:
 p=Popen(['node',str(root/'dashboard-browser-fixture.mjs'),tmp],stdout=PIPE,stderr=PIPE,text=True)
 try:
  d=json.loads(p.stdout.readline());origin=d['origin'];session=requests.Session()
  def bridge(url,opts):
   assert url.startswith('/') and not url.startswith('//');method=opts.get('method','GET');headers=opts.get('headers',{}).copy()
   if method=='POST':headers['Origin']=origin
   r=session.request(method,origin+url,headers=headers,data=opts.get('body'),timeout=8)
   return {'ok':r.ok,'data':r.json() if 'json' in r.headers.get('content-type','') else r.text}
  with sync_playwright() as pw:
   browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);pg=browser.new_page(viewport={'width':1440,'height':1000});errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
   # Isolated environment direct navigation was blocked in previous tests; use same HTTP bridge for DOM interaction.
   html=(root/'index.html').read_text().replace('<script src="/ui.js"></script>','').replace('<link rel="stylesheet" href="/style.css">','<style>'+(root/'style.css').read_text()+'</style>');pg.set_content(html);pg.expose_function('testHttpBridge',bridge);pg.evaluate("() => {window.fetch=async (url,opts={})=>{let r=await window.testHttpBridge(url,opts);return {ok:r.ok,json:async()=>r.data,blob:async()=>new Blob([r.data])}};}");pg.add_script_tag(content=(root/'ui.js').read_text());pg.locator('#code').fill(d['code']);pg.locator('#signin').click();expect(pg.locator('#detail')).to_contain_text('Ready to queue');checks.append('authenticated project status');expect(pg.locator('#siteworkflow')).to_be_enabled();expect(pg.locator('#artifact')).to_be_disabled();checks.append('approved scope and artifact gate');pg.locator('#siteworkflow').click();expect(pg.locator('#detail')).to_contain_text('3/3 tasks succeeded (100%)',timeout=15000);expect(pg.locator('#detail')).to_contain_text('Recorded tokens: 21218');expect(pg.locator('#detail')).to_contain_text('review pending');checks.append('queued workflow status and tokens');expect(pg.locator('#jobs')).to_contain_text('Website content generation · AI · succeeded');expect(pg.locator('#jobs')).to_contain_text('File integrity QA · Program · succeeded');checks.append('AI and program distinguished');expect(pg.locator('#artifact')).to_be_enabled();checks.append('artifact enabled after QA');pg.locator('#projects').select_option(d['other']);expect(pg.locator('#detail')).to_contain_text('Scope approval');expect(pg.locator('#artifact')).to_be_disabled();expect(pg.locator('#detail')).to_contain_text('not started');checks.append('project switch isolates current scope and artifact');pg.set_viewport_size({'width':390,'height':844});assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth');checks.append('mobile no horizontal overflow');assert not errors,errors;checks.append('no page errors');browser.close()
 finally:
  p.terminate();p.wait(timeout=15)
print(json.dumps({'mode':'Chromium DOM + test-only HTTP bridge, injected model','passed':len(checks),'checks':checks},indent=2))
