"""Reproducible unified profile acceptance ZIP; no install/activation."""
from pathlib import Path
import json,hashlib,sys,zipfile,stat

def sha(b):return hashlib.sha256(b).hexdigest()
def read(p):
    assert p.is_file() and not p.is_symlink() and p.stat().st_nlink==1 and p.stat().st_size<=2000000 and p.resolve()==p
    return p.read_bytes()
def build(source,runtime,batch,prior,out):
    source,runtime,batch,prior,out=map(lambda p:Path(p).resolve(),(source,runtime,batch,prior,out))
    assert not out.exists()
    raw=read(runtime/'launcher-manifest.json');m=json.loads(raw);assert m['version']=='5.2.10' and m['mode']=='deterministic_only' and sha(raw) in read(source/'build-security-process-runtime.mjs').decode()
    files={}
    for f in m['files']:
        n=f['name'];assert Path(n).name==n and n not in ('.','..');b=read(runtime/n);assert sha(b)==f['sha256'];files['runtime/'+n]=b
    assert sorted(x.name for x in runtime.iterdir())==sorted([x['name'] for x in m['files']]+['launcher-manifest.json'])
    files['runtime/launcher-manifest.json']=raw
    for n in ['unified-launcher.mjs','build-launcher-release.mjs','build-generic-runtime.mjs','build-workflow-runtime.mjs','build-bridge-runtime.mjs','build-live-workflow-runtime.mjs','build-native-readiness-runtime.mjs','build-windows-acceptance-runtime.mjs','build-windows-acceptance-hotfix-runtime.mjs','build-execution-profile-runtime.mjs','build-profile-authorization-runtime.mjs','build-environment-preflight-runtime.mjs','build-acl-diagnostics-runtime.mjs','build-security-process-runtime.mjs']:files[n]=read(source/n)
    b=read(batch);assert sha(b)=='4969f36caebc9fd1f923ed723f8c8386d5d956d72e73bf6fda8832b0b1522278';files['Start-ASH.bat']=b
    p=read(prior);assert sha(p)=='d3b55b7e17d0ab17dff6a663e2152b0ffc1305c9e9c1c631b9ab21d28b43f12e';files['previous-windows-evidence.json']=p
    files['acceptance-entry.mjs']=read(source/'security-process'/'acceptance-entry.mjs');files['README.txt']=read(source/'security-process'/'README.txt')
    manifest=json.dumps({'schema':1,'name':'ASH-Unified-Profile-Acceptance-RC4.3','liveDispatchAllowed':False,'runtimePin':sha(raw),'files':[{'name':n,'sha256':sha(files[n])} for n in sorted(files)]},separators=(',',':')).encode()
    tpl=read(source/'security-process'/'start-ash.template.mjs');assert tpl.count(b'PACKAGE_MANIFEST_PIN')==1;files['start-ash.mjs']=tpl.replace(b'PACKAGE_MANIFEST_PIN',sha(manifest).encode());files['package-manifest.json']=manifest
    with zipfile.ZipFile(out,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for n in sorted(files):
            i=zipfile.ZipInfo(n,date_time=(2026,12,10,0,0,0));i.compress_type=zipfile.ZIP_DEFLATED;i.external_attr=(stat.S_IFREG|0o644)<<16;i.create_system=3;z.writestr(i,files[n],compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    return {'archive':str(out),'sha256':sha(out.read_bytes()),'packageManifest':sha(manifest),'runtimePin':sha(raw),'payloads':len(files)-2,'bytes':out.stat().st_size}
if __name__=='__main__':print(json.dumps(build(*sys.argv[1:])))
