import pathlib,hashlib,json,zipfile,sys
from pathlib import Path
sha=lambda b:hashlib.sha256(b).hexdigest()
base=Path(sys.argv[1]); out=Path(sys.argv[2]); assert not out.exists()
files={p.name:p.read_bytes() for p in base.iterdir() if p.name in {'acl-only.py','windows-profile-security.ps1','previous-windows-evidence.json','README.txt','Start-ASH.bat','config.toml'}}
assert len(files)==6
manifest={'schema':1,'candidate':'RC4.5-ACL-only','mode':'ACL_ONLY_REVIEW_CANDIDATE','startupAllowed':False,'loginAllowed':False,'providerProbeAllowed':False,'modelDispatchAllowed':False,'files':[{'name':k,'sha256':sha(v)} for k,v in sorted(files.items())]}
# The manifest itself must be externally pinned; no circular self-asserted trust.
files['package-manifest.json']=(json.dumps(manifest,sort_keys=True,separators=(',',':'))+'\n').encode()
with zipfile.ZipFile(out,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for k,v in sorted(files.items()):
  info=zipfile.ZipInfo(k,(2026,12,10,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16;z.writestr(info,v,compresslevel=9)
print(json.dumps({'zip':sha(out.read_bytes()),'manifest':sha(files['package-manifest.json']),'files':len(files),'helper':sha(files['windows-profile-security.ps1']),'entry':sha(files['acl-only.py'])}))
