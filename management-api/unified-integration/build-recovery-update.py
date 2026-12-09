"""Reproduce the approved RC1 recovery bootstrap update from exact archived bytes.
Usage: python build-recovery-update.py RC1.zip RCA-source.json original-report.json DEST.zip
No network, local-state mutation, or inference. DEST must not exist.
"""
import hashlib,json,pathlib,sys,tempfile,zipfile
rc1,src,report,out=map(pathlib.Path,sys.argv[1:]); sha=lambda b:hashlib.sha256(b).hexdigest()
assert not out.exists()
assert sha(rc1.read_bytes())=='321a8730c6ab1e519e7c58e45ffa91927ee5f1d9ee50c20bd12d31faa9b5dceb'
assert sha(src.read_bytes())=='c4fc013cae22088ec1dda198ff3253e34171471545be9646458aae80b3a0169c'
assert sha(report.read_bytes())=='a80e364859daba3f36ce5b001e6929f8f91bfe6a4ef8b184dda107cd780ad4e7'
with zipfile.ZipFile(rc1) as z: files={n:z.read(n) for n in z.namelist()}
m=json.loads(files['package-manifest.json']);assert len(m['files'])==229 and set(files)=={'start-ash.mjs','package-manifest.json',*(f['name'] for f in m['files'])}
for f in m['files']:assert sha(files[f['name']])==f['sha256']
s={f['name']:f['content'].encode() for f in json.loads(src.read_bytes())['files']}
for n in ('rca-recovery.mjs','unified-launcher.mjs','acceptance-entry.mjs'):files[n]=s[n]
# Strengthen recovery-only entry: do not create or rerun missing fixture work; validate original journal before preflight even in offline tests.
entry=files['acceptance-entry.mjs'].decode()
old="const selected=launcherStatus(root).selection;assert(!selected||selected.active===RELEASE0,'existing_other_launcher_release');"
new="const recovering=recoveryReportBytes!==null; if(recovering)assert(fs.existsSync(path.join(root,'launcher.sqlite'))&&fs.existsSync(path.join(root,'state','release-control.sqlite')),'existing_rc1_state_required');const selected=launcherStatus(root).selection;assert(recovering?selected?.active===RELEASE0:!selected||selected.active===RELEASE0,'existing_other_launcher_release');"
assert entry.count(old)==1;entry=entry.replace(old,new)
old="try{const c=managementClient(service.origin,operateToken);for(const req of jobs){if(abort.signal.aborted)throw Error('cancelled');const old=await c('status',req);if(!old)await c('create',req);const v=old?.state==='PASS'?old:await c('run',req);"
new="try{const recovery=recovering?await import('./rca-recovery.mjs'):null;let pack;let original;if(recovery){pack=await inputs(path.join(root,'state','releases',ALIGNED),path.join(root,'state','releases',TEAM_RELEASE));original=await recovery.verifyRecoveryOrigin({state:path.join(root,'state'),pack,reportBytes:recoveryReportBytes});report.recoveryOrigin={status:'VERIFIED',reportSha256:recovery.ORIGINAL,originalUsage:original.old.usage,originalAttempts:original.old.attempts};}const c=managementClient(service.origin,operateToken);for(const req of jobs){if(abort.signal.aborted)throw Error('cancelled');const old=await c('status',req);if(recovering){assert(old?.state==='PASS','original_fixture_receipt_missing');const expected=JSON.parse(recoveryReportBytes).checks.find(x=>x.job===req.id);assert(expected&&JSON.stringify(expected.receipt)===JSON.stringify(old.receipt),'original_fixture_receipt_mismatch');}if(!old)await c('create',req);const v=old?.state==='PASS'?old:await c('run',req);"
assert entry.count(old)==1;entry=entry.replace(old,new)
old="const pack=await inputs(path.join(root,'state','releases',ALIGNED),path.join(root,'state','releases',TEAM_RELEASE));const recovery=recoveryReportBytes===null?null:await import('./rca-recovery.mjs');if(recovery)await recovery.verifyRecoveryOrigin({state:path.join(root,'state'),pack,reportBytes:recoveryReportBytes});"
new="pack??=await inputs(path.join(root,'state','releases',ALIGNED),path.join(root,'state','releases',TEAM_RELEASE));"
assert entry.count(old)==1;entry=entry.replace(old,new)
files['acceptance-entry.mjs']=entry.encode()
files['rc1-origin.json']=report.read_bytes()
files['README.txt']=b'''AI SOFTWARE HOUSE - Unified Runner RC1 Recovery Update (RC1.1)\nThis is an update to the same RC1 persistent root, not another runner.\nClose old runners and Codex jobs. Extract entire ZIP into a new folder; do not overwrite or delete old files or state.\nDouble-click Start-ASH.bat once. Existing RC1 local state is REQUIRED; missing or changed history stops.\nThe five prior fixture receipts and three real repair receipts are checked and reused; no original repair is rerun.\nAfter Windows native preflight, Y only if approved ChatGPT account, remaining subscription allowance, zero paid credits, Auto Reload OFF, no other Codex jobs. Otherwise N.\nAt most three new local roles: independent RCA mentor, targeted Developer, independent QA. Stops on duplicate or failed artifact.\nReports: %USERPROFILE%\\AI-Software-House\\unified-v1-acceptance\\reports\\unified-acceptance-report-*.json\nUpload latest report after checking sensitive content; if accepted also upload Tidy-Studio-<hash>.html.\nIf STOP, FROZEN or INTERRUPTED, do not delete locks or retry blindly. Preserve evidence and send screenshot/report.\nNo automatic online updater, no remote dispatch, no production deployment, no browser acceptance.\n'''
bootstrap=files['start-ash.mjs'].decode();bootstrap=bootstrap.replace('ASH-Unified-Runner-Acceptance-RC1','ASH-Unified-Runner-RC1-Recovery-Update')
start=bootstrap.index('const self=args.length');end=bootstrap.index('\nmain().catch',start)
bootstrap=bootstrap[:start]+'''check(args.length===0&&process.platform==='win32','windows_required');const dir=path.join(fs.realpathSync(os.homedir()),'AI-Software-House','unified-v1-acceptance');check(fs.existsSync(dir)&&fs.realpathSync(dir)===dir,'existing_rc1_state_required');const reportBytes=read(path.join(root,'rc1-origin.json'));check(sha(reportBytes)==='a80e364859daba3f36ce5b001e6929f8f91bfe6a4ef8b184dda107cd780ad4e7','recovery_report_pin');const {acceptance}=await import(pathToFileURL(path.join(root,'acceptance-entry.mjs')).href);const r=await acceptance({root:dir,bundle:root,allowPrompt:true,recoveryReportBytes:reportBytes});console.log('FINAL STATUS: '+r.report.status+'\\nReport: '+r.path)}'''+bootstrap[end:]
manifest={'schema':1,'name':'ASH-Unified-Runner-RC1-Recovery-Update','files':[{'name':n,'sha256':sha(b)} for n,b in sorted(files.items()) if n not in ('start-ash.mjs','package-manifest.json')]}
raw=json.dumps(manifest,separators=(',',':')).encode();files['package-manifest.json']=raw
bootstrap=bootstrap.replace('f635bbb3a1ac7ba0d6a9830fdb25c3717ef2f052b4d4ef8d7085fa492bb05887',sha(raw));files['start-ash.mjs']=bootstrap.encode()
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for n,b in sorted(files.items()):
  i=zipfile.ZipInfo(n,date_time=(2026,12,10,0,0,0));i.compress_type=zipfile.ZIP_DEFLATED;i.external_attr=0o100600<<16;z.writestr(i,b)
print(json.dumps({'manifestSha256':sha(raw),'payloads':len(manifest['files']),'archiveSha256':sha(out.read_bytes()),'size':out.stat().st_size}))
