#!/usr/bin/env python3
"""ASH-019: hash-verified static Pages staging smoke test. No AI or credentials."""
import argparse, hashlib, json, re, sys, urllib.request, urllib.error
from pathlib import Path
from urllib.parse import urlsplit, urljoin

MANIFEST = Path(__file__).with_name('manifest.json')
PROJECT = 'ash-stillform-staging'
EXPECTED = {'about.html','contact.html','index.html','portfolio.html','services.html','app.js','styles.css','assets/courtyard.jpg','assets/hero.jpg','assets/walnut.jpg'}
def sha(data): return hashlib.sha256(data).hexdigest()
def manifest():
    m=json.loads(MANIFEST.read_text(encoding='utf-8'))
    if m['schema']!='ASH-019-STAGING-0.1' or m['project']!=PROJECT or set(m['source_sha256'])!=EXPECTED: raise ValueError('invalid staging manifest')
    return m

def snapshot(site):
    if not site.is_dir() or site.is_symlink() or any(p.is_symlink() for p in site.rglob('*')): raise ValueError('site missing or symlink present')
    return {p.relative_to(site).as_posix():sha(p.read_bytes()) for p in site.rglob('*') if p.is_file()}
def preview(url):
    u=urlsplit(url)
    if u.scheme!='https' or not re.fullmatch(r'[0-9a-f]{8}\.'+PROJECT+r'\.pages\.dev',u.netloc) or u.path not in ('','/') or u.query or u.fragment: raise ValueError('use immutable HTTPS preview URL for the exact staging project, not production/alias')
    return 'https://'+u.netloc+'/'
class SameOrigin(urllib.request.HTTPRedirectHandler):
    def __init__(self,base): self.origin=urlsplit(base).netloc
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=urlsplit(urljoin(req.full_url,newurl))
        if u.scheme!='https' or u.netloc!=self.origin or u.query: raise ValueError('unexpected redirect destination')
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def fetch(base,path):
    op=urllib.request.build_opener(SameOrigin(base))
    req=urllib.request.Request(urljoin(base,path),headers={'Accept-Encoding':'identity','User-Agent':'ASH-019-Staging-Smoke/0.1','Cache-Control':'no-cache'})
    with op.open(req,timeout=15) as r:
        return r.status,r.geturl(),dict((k.lower(),v) for k,v in r.headers.items()),r.read(2_000_001)

def check(base,expected,get=fetch):
    tests=[]
    for name,h in sorted(expected.items()):
        path='/' if name=='index.html' else '/'+name
        try:
            code,url,headers,data=get(base,path)
            u=urlsplit(url)
            allowed={path}
            if name.endswith('.html'): allowed.add('/'+name[:-5])
            if name=='index.html': allowed.update(['/index.html','/index'])
            if code!=200 or u.scheme!='https' or u.netloc!=urlsplit(base).netloc or u.path not in allowed or u.query: raise ValueError('unexpected HTTP status or route')
            if len(data)>2_000_000 or sha(data)!=h: raise ValueError('deployed bytes differ from verified source')
            if name.endswith('.html') and 'noindex' not in headers.get('x-robots-tag','').lower(): raise ValueError('preview noindex header missing')
            tests.append({'file':name,'status':'PASS','url':url,'sha256':sha(data)})
        except Exception as e: tests.append({'file':name,'status':'FAIL','detail':str(e)[:300]})
    return tests

def main():
    a=argparse.ArgumentParser();a.add_argument('--site',type=Path,required=True);a.add_argument('--url');a.add_argument('--out',type=Path,required=True);ns=a.parse_args();m=manifest();site=ns.site.resolve();out=ns.out.resolve()
    if out.exists() or out.is_relative_to(site) or site.is_relative_to(out): a.error('new output file outside source required')
    before=snapshot(site);r={'schema':m['schema'],'commit':m['source_commit'],'mode':'http-smoke' if ns.url else 'preflight','source_sha256':before,'tests':[],'ai_model_calls':0}
    if before!=m['source_sha256']: r.update(status='FAIL',reason='source manifest mismatch')
    elif not ns.url: r.update(status='PASS',reason='10 source file hashes verified; no deployment or browser test performed')
    else:
        base=preview(ns.url);r['preview_url']=base;r['tests']=check(base,before);r['status']='PASS' if all(t['status']=='PASS' for t in r['tests']) else 'FAIL';r['reason']='HTTP asset integrity and preview noindex only; browser interactions not tested'
    out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(r,indent=2)+'\n',encoding='utf-8');print(json.dumps({'status':r['status'],'mode':r['mode'],'report':str(out)}));return 0 if r['status']=='PASS' else 1
if __name__=='__main__': sys.exit(main())
