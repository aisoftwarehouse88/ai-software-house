import tempfile,sys,importlib.util,json
from pathlib import Path
from unittest.mock import patch
import test_acl as t
m=t.m
with tempfile.TemporaryDirectory() as d:
 f=t.Fake(Path(d)); f.hook=lambda s,a:setattr(f,'active',True) if s=='configured' else None
 r=m.run_acl(t.BASE,t.P,t.Q,True,f);assert r['reason']=='other_runner_observed' and r['processSnapshotClear'] is True; print('N1 reproduced: final BLOCKED but processSnapshotClear=True')
with tempfile.TemporaryDirectory() as d:
 h=Path(d);s=h/'state';s.mkdir();(s/'release-control.sqlite').write_bytes(b'db');rc=s/'other-receipt.json';rc.write_bytes(b'old');before=m.snapshot_history(h);rc.write_bytes(b'new');assert before==m.snapshot_history(h);print('N2 reproduced: changed receipt content invisible')
 old=m.digest
 def dig(p):
  v=old(p);(h/'instance.lock').write_bytes(b'fixture');return v
 with patch.object(m,'digest',dig):m.snapshot_history(h)
 assert (h/'instance.lock').exists();print('N3 reproduced: lock appeared during digest, snapshot returned')
with tempfile.TemporaryDirectory() as d:
 f=t.Fake(Path(d)); names=[];old=f.no_extra_streams
 def streams(p):names.append(p.name);old(p)
 f.no_extra_streams=streams;r=m.run_acl(t.BASE,t.P,t.Q,True,f);assert r['status']=='LOCAL_ACL_POC_OBSERVED' and 'ASH-ACL-POC-lease' not in names;print('N4 reproduced: lease not inspected')
with tempfile.TemporaryDirectory() as d:
 f=t.Fake(Path(d));events=[];snap=f.snapshot_history;stage=f.run_stage
 def ss(h):events.append('snapshot');return snap(h)
 def st(root,pin,pspin,s,a,e):events.append(s);return stage(root,pin,pspin,s,a,e)
 f.snapshot_history=ss;f.run_stage=st;m.run_acl(t.BASE,t.P,t.Q,True,f);assert events[0]=='snapshot';print('N5 reproduced:',events)
