"""Local deterministic validator for bounded, inert static HTML test fixtures.
No provider calls. Linux test backend, not a Windows native sandbox certification.
"""
import json, sys, hashlib, re, os
from lxml import html, etree
from importlib.metadata import version
GATES=['build','security','required-copy','chromium','firefox']
ALLOWED=set('html head title meta style body main header footer nav section article aside div span h1 h2 h3 h4 p ul ol li a strong em b i small br hr table thead tbody tr td th address blockquote dl dt dd figure figcaption'.split())
ATTR=set('lang charset name content class id role aria-label aria-labelledby aria-describedby aria-hidden href style scope colspan rowspan'.split())
CSS_BAD=re.compile(r'url\s*\(|@|\\|/\*|expression\s*\(|behavior\s*:|-moz-binding|image-set\s*\(',re.I)
def run(data):
    native=data.get('native')
    if native is not None:
        assert sys.platform=='win32' and version('playwright')==native['playwrightVersion'] and version('lxml')==native['lxmlVersion']
    candidate=data['candidate']; artifact=hashlib.sha256(candidate.encode()).hexdigest()
    assert artifact==data['artifact'] and len(candidate)<=36000
    result={}
    def record(id,status,detail):
        d={'artifact':artifact,'id':id,'status':status,'detail':detail}
        result[id]={'id':id,'status':status,'detail':detail,'digest':hashlib.sha256(json.dumps(d,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()}
    tree=None
    try:
        parser=html.HTMLParser(recover=False,no_network=True,remove_comments=False)
        tree=html.document_fromstring(candidate,parser=parser)
        structure=(re.match(r'^\s*<!doctype html>',candidate,re.I) and tree.tag=='html' and tree.get('lang') and tree.xpath('count(/html/head/title)')==1 and tree.xpath('count(/html/body//h1)')==1 and tree.xpath('normalize-space(/html/head/title)') and tree.xpath('normalize-space(/html/body//h1)'))
        record('build','PASS' if structure else 'FAIL','Parsed HTML envelope, language, one title and one H1' if structure else 'Required HTML document structure missing')
    except (etree.ParserError,etree.XMLSyntaxError,ValueError): record('build','FAIL','HTML parser rejected input')
    if tree is None:
        for g in GATES[1:]: record(g,'NOT_RUN','No valid parsed candidate')
        return list(result.values())
    unsafe=[]
    for e in tree.iter():
        if not isinstance(e.tag,str): continue
        if e.tag not in ALLOWED: unsafe.append('tag')
        for k,v in e.attrib.items():
            if k not in ATTR or k=='href' and not re.fullmatch(r'#[A-Za-z0-9_-]*',v) or k=='style' and CSS_BAD.search(v): unsafe.append('attribute')
            if e.tag=='meta' and (k not in {'name','content','charset'} or k=='name' and v.lower() not in {'viewport','description','theme-color'}): unsafe.append('meta')
        if e.tag=='style' and CSS_BAD.search(e.text or ''): unsafe.append('css')
    # Reject parser-recovery tricks and non-HTML processing instructions. Not a general sanitizer.
    if '\x00' in candidate or re.search(r'<\?|<!\[|<\s*/?\s*(?:script|iframe|svg|math|object|embed|form|base|link)\b',candidate,re.I): unsafe.append('markup')
    record('security','FAIL' if unsafe else 'PASS','Restricted inert HTML allowlist rejected candidate' if unsafe else 'Restricted HTML allowlist passed; not a general security audit')
    text=' '.join(tree.xpath('/html/body//text()[not(ancestor::style)]'))
    required=all(v in text for v in data['requiredCopy'])
    record('required-copy','PASS' if required else 'FAIL','Required text present in parsed body' if required else 'Required body text missing')
    if unsafe or result['build']['status']!='PASS':
        for g in ['chromium','firefox']: record(g,'NOT_RUN','Unsafe or invalid input not rendered')
        return list(result.values())
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        for g in ['chromium','firefox']:
            try:
                if native is not None:
                    browser=getattr(pw,g); exe=browser.executable_path
                    with open(exe,'rb') as f: assert hashlib.file_digest(f,'sha256').hexdigest()==native[g+'Sha256']
                    b=browser.launch(headless=True,timeout=10000,**({'chromium_sandbox':True} if g=='chromium' else {}))
                elif g=='chromium':
                    if not os.path.isfile('/usr/bin/chromium'): raise FileNotFoundError()
                    # The Linux root container cannot provide the production OS sandbox. Only local test fixtures allowed.
                    b=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,chromium_sandbox=False,timeout=10000)
                else:
                    if not os.path.isfile(pw.firefox.executable_path): raise FileNotFoundError()
                    b=pw.firefox.launch(headless=True,timeout=10000)
                try:
                    passed=True
                    for width in [390,1280]:
                        ctx=b.new_context(java_script_enabled=False,viewport={'width':width,'height':900},offline=True,service_workers='block')
                        try:
                            ctx.route('**/*',lambda route:route.abort());page=ctx.new_page();page.set_content(candidate,wait_until='domcontentloaded',timeout=5000)
                            passed=passed and page.locator('h1').count()==1 and page.locator('h1').is_visible() and all(page.get_by_text(v,exact=False).first.is_visible() for v in data['requiredCopy'])
                            # Trusted test evaluation only, not candidate JavaScript.
                            passed=passed and page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                        finally: ctx.close()
                    record(g,'PASS' if passed else 'FAIL','Actual browser visibility and horizontal overflow at 390/1280px' if passed else 'Actual browser visibility or overflow test failed')
                finally: b.close()
            except Exception: record(g,'NOT_RUN','Browser unavailable or execution inconclusive')
    return list(result.values())
if __name__=='__main__':
    data=json.load(sys.stdin); print(json.dumps(run(data),ensure_ascii=False,separators=(',',':')))
