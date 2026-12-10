"""Reproducible internal candidate ZIP. No installation or live dispatch."""
from pathlib import Path
import json,hashlib,sys,zipfile,stat

def sha(b):return hashlib.sha256(b).hexdigest()
def read(p):
    assert p.is_file() and not p.is_symlink() and p.stat().st_nlink==1 and p.stat().st_size<=2000000 and p.resolve()==p
    return p.read_bytes()
def build(source,runtime,legacy_batch,out):
    source,runtime,legacy_batch,out=map(lambda p:Path(p).resolve(),(source,runtime,legacy_batch,out))
    assert not out.exists()
    raw=read(runtime/'launcher-manifest.json');m=json.loads(raw);assert m['version']=='5.2.5' and m['mode']=='deterministic_only' and sha(raw) in read(source/'build-windows-acceptance-hotfix-runtime.mjs').decode()
    files={}
    for f in m['files']:
        n=f['name'];assert Path(n).name==n and n not in ('.','..');b=read(runtime/n);assert sha(b)==f['sha256'];files['runtime/'+n]=b
    assert sorted(x.name for x in runtime.iterdir())==sorted([x['name'] for x in m['files']]+['launcher-manifest.json'])
    files['runtime/launcher-manifest.json']=raw
    for n in ['unified-launcher.mjs','build-launcher-release.mjs','build-generic-runtime.mjs','build-workflow-runtime.mjs','build-bridge-runtime.mjs','build-live-workflow-runtime.mjs','build-native-readiness-runtime.mjs','build-windows-acceptance-runtime.mjs','build-windows-acceptance-hotfix-runtime.mjs']:files[n]=read(source/n)
    batch=read(legacy_batch);assert sha(batch)=='4969f36caebc9fd1f923ed723f8c8386d5d956d72e73bf6fda8832b0b1522278';files['Start-ASH.bat']=batch
    files['acceptance-entry.mjs']=read(source/'windows-acceptance-hotfix'/'acceptance-entry.mjs')
    files['README.txt']=read(source/'windows-acceptance-hotfix'/'WINDOWS-ACCEPTANCE-README.txt')
    manifest=json.dumps({'schema':1,'name':'ASH-Unified-Windows-Acceptance-RC3.1','liveDispatchAllowed':False,'runtimePin':sha(raw),'files':[{'name':n,'sha256':sha(files[n])} for n in sorted(files)]},separators=(',',':')).encode()
    tpl=read(source/'windows-acceptance-hotfix'/'start-ash.template.mjs');assert tpl.count(b'PACKAGE_MANIFEST_PIN')==1;files['start-ash.mjs']=tpl.replace(b'PACKAGE_MANIFEST_PIN',sha(manifest).encode());files['package-manifest.json']=manifest
    with zipfile.ZipFile(out,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for n in sorted(files):
            i=zipfile.ZipInfo(n,date_time=(2026,12,10,0,0,0));i.compress_type=zipfile.ZIP_DEFLATED;i.external_attr=(stat.S_IFREG|0o644)<<16;i.create_system=3;z.writestr(i,files[n],compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    return {'archive':str(out),'sha256':sha(out.read_bytes()),'packageManifest':sha(manifest),'runtimePin':sha(raw),'payloads':len(files)-2}
if __name__=='__main__':print(json.dumps(build(*sys.argv[1:])))
