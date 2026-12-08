from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import Popen,PIPE
from playwright.sync_api import sync_playwright,expect
import json
root=Path(__file__).parent
results=[]
def check(n,x):
    assert x,n
    results.append(n)
with TemporaryDirectory(prefix='ash-browser-') as tmp:
    p=Popen(['node',str(root/'server.mjs'),tmp],stdout=PIPE,stderr=PIPE,text=True)
    try:
        origin=p.stdout.readline().strip().removeprefix('Open: ')
        code=p.stdout.readline().strip().removeprefix('Local session code (do not share): ')
        assert origin.startswith('http://127.0.0.1:') and len(code)==64
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
            pg=browser.new_page(viewport={'width':1440,'height':1000});errors=[];out=[]
            pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('request',lambda r:out.append(r.url) if not r.url.startswith(origin+'/') else None)
            pg.goto(origin);expect(pg.locator('#login')).to_be_visible();check('actual HTTP page',pg.title()=='ASH Local Integration')
            pg.locator('#code').fill('wrong');pg.locator('#signin').click();expect(pg.locator('#notice')).to_have_text('invalid_code');check('invalid local session denied',pg.locator('#app').is_hidden())
            pg.locator('#code').fill(code);pg.locator('#signin').click();expect(pg.locator('#app')).to_be_visible();check('real session login',pg.locator('#code').input_value()=='')
            pg.locator('#name').fill('Browser Alpha');pg.locator('#requirement').fill('Synthetic website fixture');pg.locator('#transcript').fill('Editable transcript');pg.locator('#attachment').set_input_files({'name':'notes.txt','mimeType':'text/plain','buffer':b'Actual text content'});pg.locator('#ref').fill('https://example.org');pg.locator('#prepare').click();expect(pg.locator('#draft')).to_have_value(__import__('re').compile('Actual text content'));check('actual local file extraction', 'SHA256' in pg.locator('#draft').input_value())
            pg.locator('#create').click();expect(pg.locator('#summary')).to_contain_text('Browser Alpha');check('real draft not approved',pg.locator('#workflow').is_disabled());pg.locator('#approve').click();expect(pg.locator('#workflow')).to_be_enabled();pg.locator('#workflow').click();expect(pg.locator('#summary')).to_contain_text('3/3 succeeded',timeout=15000);check('single approval automatic three-job workflow',pg.locator('#jobs').inner_text().count('succeeded')==3)
            alpha=pg.locator('#projects').input_value();pg.locator('#context').select_option(alpha);pg.locator('#message').fill('status');pg.locator('#send').click();expect(pg.locator('#chat')).to_contain_text('Browser Alpha: 3/3');check('real status query PM', 'Project Manager' in pg.locator('#chat').inner_text());pg.locator('#context').select_option('');check('no cross-context chat leak',pg.locator('#chat').inner_text()=='')
            pg.locator('#edit').fill('New approved scope required');pg.locator('#revise').click();expect(pg.locator('#summary')).to_contain_text('Scope revision 2');check('revision invalidates approval',pg.locator('#workflow').is_disabled());pg.reload();expect(pg.locator('#summary')).to_contain_text('Scope revision 2');check('browser refresh persists actual state', 'Browser Alpha' in pg.locator('#summary').inner_text())
            pg.set_viewport_size({'width':390,'height':844});check('mobile no overflow',pg.evaluate('document.documentElement.scrollWidth <= innerWidth'));check('no page errors',not errors);check('no external HTTP requests',not out);browser.close()
    finally:
        p.terminate();p.wait(timeout=15)
print(json.dumps({'tests':len(results),'passed':len(results),'names':results},indent=2))
