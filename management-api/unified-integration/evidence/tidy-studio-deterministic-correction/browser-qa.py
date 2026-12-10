"""Browser acceptance for exact offline candidate, not a synthetic HTML fixture."""
import json, pathlib, hashlib, sys, os
from playwright.sync_api import sync_playwright
root=pathlib.Path(sys.argv[1]); html=(root/'Tidy-Studio-candidate.html').read_bytes(); r=json.loads((root/'correction-report.json').read_text()); assert hashlib.sha256(html).hexdigest()==r['patch']['outputHtmlSha256'];results=[]
def check(name,fn):
 try:
  val=fn(); assert val is not False;results.append({'name':name,'status':'PASS','evidence':val})
 except Exception as e:results.append({'name':name,'status':'FAIL','reason':str(e)[:500]})
with sync_playwright() as pw:
 for name,engine,exe in [('Chromium',pw.chromium,'/usr/bin/chromium'),('Firefox',pw.firefox,pw.firefox.executable_path)]:
  if not os.path.isfile(exe):results.append({'name':name,'status':'NOT_RUN','reason':'browser binary unavailable'});continue
  try:b=engine.launch(executable_path=exe,headless=True,args=['--no-sandbox'] if name=='Chromium' else [])
  except Exception as e:results.append({'name':name,'status':'NOT_RUN','reason':str(e)[:300]});continue
  ctx=b.new_context(); reqs=[]; errors=[];url='http://ash-qa.invalid/'
  def route(rt):
   if rt.request.url==url and rt.request.is_navigation_request() and rt.request.method=='GET':rt.fulfill(status=200,content_type='text/html; charset=utf-8',body=html)
   else:reqs.append(rt.request.url);rt.abort()
  ctx.route('**/*',route);p=ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.set_default_timeout(3500)
  for w in [1280,768,375,320]:
   p.set_viewport_size({'width':w,'height':900});prefix=f'{name} {w}';p.set_content(html.decode('utf-8'));reqs.clear();errors.clear()
   check(prefix+' headings and title',lambda: p.locator('h1').count()==1 and p.locator('html').get_attribute('lang')=='en' and p.title()=='Tidy Studio | Home Cleaning')
   def layout():
    x=p.evaluate('''()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,copy:document.querySelector('#hero .stack').getBoundingClientRect().bottom,illustration:document.querySelector('#hero .panel').getBoundingClientRect().top})''');assert x['scroll']<=x['client'],x
    if w<=375:assert x['illustration']>=x['copy'],x
    return x
   check(prefix+' responsive layout',layout)
   def form():
    assert p.locator('form').count()==1; labels=p.locator('form label');assert labels.count()==3
    for l in labels.all():
     f=p.locator('#'+l.get_attribute('for'));assert f.count()==1 and l.is_visible();f.fill('Sample test');assert f.input_value()=='Sample test' and f.get_attribute('name') is None
    assert p.locator('form button,form input[type=submit]').count()==0;assert p.get_by_text('Inquiry submission is unavailable in this prototype.',exact=False).is_visible();return {'labels':labels.count()}
   check(prefix+' labels, typing and disclosure',form)
   def links():
    for selector,h in [('#hero a[href="#contact"]','#contact'),('#hero a[href="#services"]','#services'),('#contact a[href="#services"]','#services')]:p.locator(selector).click();assert p.evaluate('location.hash')==h
    return True
   check(prefix+' anchor navigation',links)
   def tab():
    p.set_content(html.decode('utf-8'));focus=[]
    for _ in range(12):
     p.keyboard.press('Tab');focus.append(p.evaluate('''()=>{let e=document.activeElement,s=getComputedStyle(e);return {tag:e.tagName,id:e.id,href:e.getAttribute('href'),outline:s.outlineStyle,shadow:s.boxShadow}}'''))
    controls=[x for x in focus if x['tag'] in ['A','INPUT','TEXTAREA']];assert all(x['outline']!='none' or x['shadow']!='none' for x in controls);assert len({x['id'] for x in controls if x['id'].startswith('demo-')})==3;return {'focused':len(controls)}
   check(prefix+' keyboard focus',tab)
   def nosubmit():
    p.set_content(html.decode('utf-8'));reqs.clear();before=p.url
    for f in p.locator('form input, form textarea').all():f.fill('Sample');f.press('Enter');p.wait_for_timeout(50);assert p.url==before
    assert not reqs,reqs;assert not errors,errors;return {'externalRequests':len(reqs),'pageErrors':len(errors)}
   check(prefix+' no transmission or JS error',nosubmit)
   def contrast():
    z=p.evaluate('''()=>{let row=document.querySelector('#hero ul[aria-hidden=true] > li'),el=row.parentElement;const rgb=s=>(s.match(/[\\d.]+/g)||[]).map(Number);const lum=a=>a.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,b,i)=>a+b*[.2126,.7152,.0722][i],0);let bg=rgb(getComputedStyle(el).backgroundColor).slice(0,3),fg=rgb(getComputedStyle(row).color).slice(0,3),op=+getComputedStyle(row).opacity;fg=fg.map((v,i)=>v*op+bg[i]*(1-op));let l=[lum(bg),lum(fg)].sort((a,b)=>b-a);return {ratio:(l[0]+.05)/(l[1]+.05),rows:el.children.length}}''');assert z['ratio']>=4.5 and z['rows']==5;return z
   check(prefix+' decorative glyph contrast',contrast)
   def ax():
    if name!='Chromium':return p.locator('#hero ul[aria-hidden=true]').count()==1
    client=ctx.new_cdp_session(p);tree=client.send('Accessibility.getFullAXTree')['nodes'];caption=[x for x in tree if x.get('name',{}).get('value')=='Afternoon sun across the front step' and not x.get('ignored',True)];glyph=[x for x in tree if '☀' in x.get('name',{}).get('value','') and not x.get('ignored',True)];client.detach();assert caption and not glyph;return {'captionExposed':bool(caption),'glyphExposed':bool(glyph)}
   check(prefix+' accessibility tree',ax)
   p.set_content(html.decode('utf-8'));p.screenshot(path=str(root/f'{name}-{w}.png'),full_page=True)
  ctx.close();b.close()
summary={s:sum(x['status']==s for x in results) for s in ['PASS','FAIL','NOT_RUN']};(root/'browser-results.json').write_text(json.dumps({'artifactSha256':r['patch']['outputHtmlSha256'],'servedVia':'HTTP navigation blocked by environment; Playwright set_content on blank document using exact local bytes, no live deployment; network requests blocked','summary':summary,'results':results},indent=2)+'\n');print(summary);print([x for x in results if x['status']!='PASS']);sys.exit(bool(summary['FAIL']))
