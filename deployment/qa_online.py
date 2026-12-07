#!/usr/bin/env python3
"""ASH-017 V0.1: deterministic, offline Stillform fixture QA. No AI calls."""
import argparse, base64, functools, hashlib, json, mimetypes, re, sys, threading, time
from pathlib import Path
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, unquote

PREVIEW="https://f84ab4cd.ash-stillform-staging.pages.dev/"

def canonical(name):
    path, sep, fragment = name.partition("#")
    path = "" if path == "index.html" else path.removesuffix(".html")
    return PREVIEW + path + (sep + fragment if sep else "")

def allowed_online(url, method, resource_type, files):
    u=urlsplit(url)
    if u.scheme!="https" or u.netloc!=urlsplit(PREVIEW).netloc or u.query or method not in ("GET","HEAD") or resource_type not in ("document","stylesheet","script","image","font"): return False
    path=unquote(u.path.lstrip("/"))
    return path in files or path in {"", "index", "about", "services", "portfolio", "contact"}


PAGES=['index.html','services.html','portfolio.html','about.html','contact.html']
SIZES=[(1440,900),(1366,768),(1024,768),(375,812),(320,568)]
class Parser(HTMLParser):
    def __init__(self): super().__init__(); self.ids=[]; self.refs=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if 'id' in a: self.ids.append(a['id'])
        for k in ('href','src'):
            if k in a: self.refs.append(a[k])

def snapshot(root):
    return {str(p.relative_to(root)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(root.rglob('*')) if p.is_file()}

def static(root):
    errors=[]; parsers={}; count=0
    for name in PAGES+['styles.css','app.js','assets/hero.jpg','assets/walnut.jpg','assets/courtyard.jpg']:
        if not (root/name).is_file(): errors.append(f'missing: {name}')
    for name in PAGES:
        if not (root/name).is_file(): continue
        p=Parser(); p.feed((root/name).read_text(encoding='utf-8-sig')); parsers[name]=p
        if len(set(p.ids))!=len(p.ids): errors.append(f'{name}: duplicate ID')
    for name,p in parsers.items():
        for ref in p.refs:
            count+=1; u=urlsplit(ref)
            if u.scheme or u.netloc or u.path.startswith('/') or '\\' in u.path:
                errors.append(f'{name}: forbidden external/absolute reference {ref}'); continue
            f=(root/(unquote(u.path) or name)).resolve()
            if not f.is_relative_to(root) or not f.is_file(): errors.append(f'{name}: missing/unsafe {ref}'); continue
            if u.fragment and (f.name not in parsers or unquote(u.fragment) not in parsers[f.name].ids): errors.append(f'{name}: invalid anchor {ref}')
    return {'references_checked':count,'errors':errors}

def inline(root,name):
    s=(root/name).read_text(encoding='utf-8-sig')
    s=re.sub(r'<link\b[^>]*href="styles\.css"[^>]*>',lambda _: '<style>'+ (root/'styles.css').read_text()+'</style>',s)
    s=re.sub(r'<script\b[^>]*src="app\.js"[^>]*></script>', '',s)
    s=re.sub(r'src="(assets/[^\"]+)"',lambda m:'src="data:'+mimetypes.guess_type(m[1])[0]+';base64,'+base64.b64encode((root/m[1]).read_bytes()).decode()+'"',s)
    return s.replace('</body>','<script>'+ (root/'app.js').read_text()+'</script></body>')

class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store');super().end_headers()

def main():
    a=argparse.ArgumentParser();a.add_argument('--site',required=True,type=Path);a.add_argument('--out',required=True,type=Path);a.add_argument('--mode',choices=['http','inline','online'],default='http');a.add_argument('--browser',type=Path);ns=a.parse_args()
    root=ns.site.resolve();out=ns.out.resolve()
    if not root.is_dir() or out.is_relative_to(root) or root.is_relative_to(out): a.error('existing site and separate new output directory required')
    if any(p.is_symlink() for p in root.rglob('*')): a.error('symlink paths are not accepted')
    out.mkdir(parents=True,exist_ok=False)
    before=snapshot(root);start=time.monotonic();report={'schema':'ASH-019-ONLINE-QA-0.1','mode':ns.mode,'fixture':'Stillform','tests':[],'limitations':[],'ai_model_calls':0,'static':static(root)}
    server=None; browser=None
    if ns.mode=='online':
        report['preview_url']=PREVIEW
        report['limitations'].append('Scoped functional/viewport checks; not a full accessibility, security, performance or visual audit.')
    def target(name): return canonical(name) if ns.mode=='online' else base+name
    def result(name,status,detail=''): report['tests'].append({'name':name,'status':status,'detail':detail})
    def check(name,fn):
        try: fn();result(name,'PASS')
        except Exception as e: result(name,'FAIL',str(e)[:1200])
    def need(cond,msg):
        if not cond: raise AssertionError(msg)
    def finish():
        result('source integrity','PASS' if snapshot(root)==before else 'FAIL')
        counts={k:sum(t['status']==k for t in report['tests']) for k in ['PASS','FAIL','BLOCKED','NOT_RUN']}
        report['counts']=counts;report['duration_seconds']=round(time.monotonic()-start,2)
        report['status']='FAIL' if counts['FAIL'] else 'BLOCKED' if counts['BLOCKED'] else 'PARTIAL' if counts['NOT_RUN'] or ns.mode=='inline' else 'PASS'
        report['source_sha256']=before
        (out/'qa-report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
        print(json.dumps({'status':report['status'],'counts':counts,'report':str(out/'qa-report.json')}));return {'PASS':0,'FAIL':1,'BLOCKED':2,'PARTIAL':3}[report['status']]
    try:
        if ns.mode=='online' and before!={'about.html': '2aa4d2c850456b5e0ec2e985ff8ac88bc046323c84448358b17db6c7975ec997', 'app.js': '000177a53c13f273b6eef06fbaeb79627b94c0af1169ac3202ca409544974965', 'contact.html': '6b331830c2dda39e07d3fa9c5fbde7c30018d33fcd1837c3a6d756edfc509ae4', 'index.html': '37f302b617ae127744e2d3018fd7fbe1c15fcc9b3e99614f39dc3a38bd8bbe10', 'portfolio.html': '43fcd15b937ffa604050906ff0af6a332a3d3bc201e816cfd9d965ec18f41210', 'services.html': '75250536b8310950368eba6a41c31a65d944048e253d6eba6a12e05ed197b5a7', 'styles.css': 'e85cb0fec8e25da60c445bf99c6fc6baa28c5eba892b64d87a83e02641a51307', 'assets/courtyard.jpg': 'c444e0b21b692fd498d752f42bcac02d39c8f620012763dfd9ebdbcf68f36d44', 'assets/hero.jpg': '1544dbe6939003d4107d67b6a08c2605104acd1ae8b77d643c9a8ca5a1d8acc1', 'assets/walnut.jpg': 'c253024b4a830187ae3419ca08019a9807de192c5e5fa1430247dc9b3a49dbb5'}: result('verified baseline','FAIL','source hashes differ');return finish()
        if report['static']['errors']: result('static','FAIL',str(report['static']['errors']));return finish()
        result('static','PASS')
        from playwright.sync_api import sync_playwright
        if ns.mode=='http':
            server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
            threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_port}/'
        elif ns.mode=='online': base=PREVIEW
        else: base=None;report['limitations'].append('Inlined document fallback; real navigation, history and server-path tests NOT run.')
        with sync_playwright() as p:
            try: browser=p.chromium.launch(headless=True,**({'executable_path':str(ns.browser)} if ns.browser else {}))
            except Exception as e: result('browser launch','BLOCKED',str(e)[:1200]);return finish()
            ctx=browser.new_context(viewport={'width':1366,'height':768},service_workers='block',reduced_motion='reduce');ctx.set_default_timeout(4000);ctx.set_default_navigation_timeout(7000)
            requests=[];errors=[]
            def route(r):
                u=r.request.url
                if ns.mode=='online' and allowed_online(u,r.request.method,r.request.resource_type,before): r.continue_()
                elif ns.mode!='online' and base and u.startswith(base) and not urlsplit(u).query and unquote(urlsplit(u).path.lstrip('/')) in before and r.request.method in ('GET','HEAD') and r.request.resource_type in ('document','stylesheet','script','image','font'): r.continue_()
                elif u.startswith(('data:','about:')): r.continue_()
                else: requests.append(u);r.abort()
            ctx.route('**/*',route)
            if ns.mode=='online':
                ctx.on('request',lambda r: requests.append(r.url) if not r.url.startswith(('data:','about:')) and not allowed_online(r.url,r.method,r.resource_type,before) else None)
            def new_page():
                q=ctx.new_page();q.on('pageerror',lambda e:errors.append(str(e)));q.on('console',lambda m: errors.append(m.text) if m.type=='error' else None);return q
            page=new_page()
            def load(name):
                nonlocal page
                if base:
                    response=page.goto(target(name),wait_until='load');need(response is not None and response.ok,'non-success navigation response');need(page.url==target(name),'unexpected final URL '+page.url)
                else:
                    size=page.viewport_size;page.close();page=new_page();page.set_viewport_size(size);page.set_content(inline(root,name),wait_until='load')
            try: load('index.html')
            except Exception as e: result('initial navigation','BLOCKED',str(e)[:1200]);return finish()
            result('initial HTTP navigation' if base else 'initial inline document load','PASS')
            def render(name,w,h):
                page.set_viewport_size({'width':w,'height':h});load(name)
                page.locator('img').evaluate_all('(imgs)=>imgs.forEach(i=>i.loading="eager")')
                page.wait_for_function('Array.from(document.images).every(i=>i.complete)')
                need(page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'horizontal overflow')
                need(page.locator('h1').count()==1,'expected one h1')
                need(page.locator('#primary-nav [aria-current="page"]').get_attribute('href')==name,'active nav wrong')
                need(page.evaluate('Array.from(document.images).every(i=>i.naturalWidth>0)'),'image failed')
                if name=='index.html':
                    box=page.locator('.hero .button').bounding_box();need(box and box['y']>=0 and box['y']+box['height']<=h+1,'hero CTA below fold')
                if (w,h) in [(1366,768),(375,812)]: page.screenshot(path=str(out/f'{name[:-5]}-{w}.png'),full_page=True,timeout=7000)
            for w,h in SIZES:
                for n in PAGES: check(f'render {n} {w}x{h}',lambda n=n,w=w,h=h:render(n,w,h))
            def menu():
                page.set_viewport_size({'width':375,'height':812});load('index.html');m=page.locator('.menu-toggle');m.click();need(m.get_attribute('aria-expanded')=='true','menu not expanded');page.locator('#primary-nav a').first.focus();page.keyboard.press('Escape');need(m.get_attribute('aria-expanded')=='false','menu did not close');need(m.evaluate('(e)=>document.activeElement===e'),'focus not restored')
            check('mobile menu + Escape',menu)
            def form():
                load('contact.html');submit=page.locator('button[type=submit]');submit.click();need(page.locator('[aria-invalid=true]').count()==4,'required validation count');page.locator('#name').fill('QA Sample');page.locator('#email').fill('wrong');page.locator('#location').fill('KL');page.locator('#project').fill('Fictional QA fixture');submit.click();need(page.locator('#email').get_attribute('aria-invalid')=='true','invalid email not detected');page.locator('#email').fill('qa@example.invalid');submit.click();need('No information was transmitted or stored' in page.locator('.form-status').inner_text(),'mock success disclosure missing');need(page.locator('#email').input_value()=='','form did not reset')
            check('mock form validation and submission',form)
            if base:
                def nav():
                    page.set_viewport_size({'width':1366,'height':768})
                    for n in PAGES:
                        load('index.html');page.locator(f'#primary-nav a[href="{n}"]').click();page.wait_for_url(target(n));need(page.url==target(n),'wrong navigation '+page.url)
                    load('index.html');page.locator('.hero .button').click();page.wait_for_url(target('contact.html#consultation-enquiry'));need(page.url==target('contact.html#consultation-enquiry'),'CTA wrong');need(page.locator('#consultation-enquiry').evaluate('(e)=>document.activeElement===e'),'fragment focus missing');page.go_back();need(page.url==target('index.html'),'back failed');page.go_forward();need(page.url==target('contact.html#consultation-enquiry'),'forward failed')
                    for anchor in ['interior-design','space-planning','materials-and-finishes']:
                        load('index.html');page.locator(f'a[href="services.html#{anchor}"]').click();page.wait_for_url(target('services.html#'+anchor));need(page.url==target('services.html#'+anchor),'service link wrong');need(page.locator('#'+anchor).is_visible(),'anchor missing')
                    page.set_viewport_size({'width':375,'height':812});load('index.html');page.locator('.menu-toggle').click();page.locator('#primary-nav a[href="portfolio.html"]').click();page.wait_for_url(target('portfolio.html'));need(page.url==target('portfolio.html'),'mobile link failed');need(page.locator('.menu-toggle').get_attribute('aria-expanded')=='false','menu not reset')
                check('real navigation, service anchors, CTA, history, mobile link',nav)
            else: result('real navigation, service anchors, CTA, history, mobile link','NOT_RUN','requires actual HTTP path')
            check('no page/console errors',lambda:need(not errors,str(errors)))
            check('no prohibited requests',lambda:need(not requests,str(requests)))
            ctx.close();browser.close();browser=None
    except Exception as e: result('runner infrastructure','BLOCKED',str(e)[:1200])
    finally:
        if server: server.shutdown();server.server_close()
        if browser:
            try: browser.close()
            except Exception: pass
    return finish()
    
if __name__ == "__main__": sys.exit(main())
