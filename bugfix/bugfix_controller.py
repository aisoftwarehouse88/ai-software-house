#!/usr/bin/env python3
"""ASH-018 V0.1 — bounded repair pilot for the verified Stillform fixture."""
import argparse, hashlib, json, os, re, shutil, subprocess, sys, time
from pathlib import Path

BAD = 'href="services.html#ash018-broken-anchor"'
ORIGINAL = 'href="services.html#interior-design"'
RUNNER_HASH = '8a59293b62b65f6bdde24f8b7d62b2f0c612d86cab1ee09ee997fa505850aa6f'
REPORT_HASH = '903c979af0be97b49242fa387e3dbfa5e649a68fe33563b9441038e15760d697'
ALLOWED = {'interior-design','space-planning','materials-and-finishes'}

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def snapshot(root):
    if any(p.is_symlink() for p in root.rglob('*')): raise ValueError('symlinks not permitted')
    return {p.relative_to(root).as_posix():sha(p) for p in root.rglob('*') if p.is_file()}
def write_json(p,obj): p.write_text(json.dumps(obj,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
def read_json(p): return json.loads(p.read_text(encoding='utf-8-sig'))

def qa_status(report,code,actual):
    counts=report['counts']; status=report['status']; tests=report['tests']
    if report['schema']!='ASH-017-QA-0.1' or report['mode']!='http' or report['source_sha256']!=actual: raise ValueError('QA evidence identity mismatch')
    if any(counts.get(k)!=sum(t['status']==k for t in tests) for k in ('PASS','FAIL','BLOCKED','NOT_RUN')): raise ValueError('QA counts inconsistent')
    if code!={'PASS':0,'FAIL':1,'BLOCKED':2,'PARTIAL':3}.get(status): raise ValueError('QA status/exit mismatch')
    if status=='PASS' and (counts!={'PASS':33,'FAIL':0,'BLOCKED':0,'NOT_RUN':0} or len(tests)!=33): raise ValueError('Incomplete PASS')
    return status

def eligible(report):
    return (report['status']=='FAIL' and report['counts']['FAIL']==1 and not report['counts']['BLOCKED'] and not report['counts']['NOT_RUN'] and
            report['static']['errors']==['index.html: invalid anchor services.html#ash018-broken-anchor'] and
            any(t['name']=='static' and t['status']=='FAIL' for t in report['tests']))

def apply_patch(root, proposal):
    if set(proposal)!= {'old','new'} or proposal['old']!=BAD: raise ValueError('unexpected patch scope')
    m=re.fullmatch(r'href="services\.html#([a-z-]+)"',proposal['new'])
    if not m or m[1] not in ALLOWED: raise ValueError('invalid replacement target')
    if proposal['new']==BAD: raise ValueError('no progress')
    p=root/'index.html'; data=p.read_bytes(); old=BAD.encode(); new=proposal['new'].encode()
    if data.count(old)!=1: raise ValueError('expected exactly one broken reference')
    p.write_bytes(data.replace(old,new,1))

def execute_loop(site, out, qa, repair, max_attempts):
    """Adapters return verified status/report and constrained patch respectively."""
    history=[]; calls=0
    def finish(status,reason):
        result={'schema':'ASH-018-LOOP-0.1','status':status,'reason':reason,'repair_attempts':calls,'max_attempts':max_attempts,'history':history,'source_sha256':snapshot(site)}
        write_json(out/'loop-report.json',result);return result
    for i in range(max_attempts+1):
        try: status,report=qa(i);history.append({'event':'QA','round':i,'status':status,'counts':report['counts']})
        except Exception as e: return finish('BLOCKED','QA evidence or infrastructure: '+str(e)[:500])
        if status=='PASS': return finish('PASS','full independent QA passed')
        if status!='FAIL': return finish('BLOCKED','QA '+status+'; no repair dispatched')
        if not eligible(report): return finish('FAIL','failure outside authorized repair contract')
        if calls>=max_attempts: return finish('LIMIT','repair attempt limit reached')
        before=snapshot(site);calls+=1
        try:
            proposal=repair(i,report)
            if snapshot(site)!=before: raise ValueError('repair adapter modified source directly')
            apply_patch(site,proposal)
            after=snapshot(site)
            if set(after)!=set(before) or {k for k in before if before[k]!=after[k]}!={'index.html'}: raise ValueError('unexpected source changes')
            history.append({'event':'PATCH','round':i,'status':'APPLIED','file':'index.html','proposal':proposal})
        except Exception as e:
            history.append({'event':'PATCH','round':i,'status':'REJECTED'})
            return finish('BLOCKED','repair rejected or unavailable: '+str(e)[:500])
    return finish('LIMIT','unexpected loop exhaustion')

def codex_adapter(exe, site, out, model, timeout):
    def repair(i,report):
        d=out/f'repair-{i+1}';d.mkdir(); reply=d/'reply.json'; log=d/'codex.jsonl'
        schema=d/'schema.json';write_json(schema,{'type':'object','properties':{'old':{'type':'string'},'new':{'type':'string'}},'required':['old','new'],'additionalProperties':False})
        # Only small relevant evidence is passed, no source tree or unrelated customer data.
        text=(site/'index.html').read_text(encoding='utf-8-sig')
        line=next(l.strip() for l in text.splitlines() if BAD in l)
        prompt=('Repair a single broken HTML link. Do not use tools or edit files. Return only JSON with keys old and new, each the exact href attribute including quotes. '
                'Use the intended destination inferred from the link label. Valid service anchors: '+', '.join(sorted(ALLOWED))+'\nQA error: '+report['static']['errors'][0]+'\nHTML: '+line)
        args=[exe,'exec','--ignore-user-config','--skip-git-repo-check','--strict-config','--sandbox','read-only','-c','windows.sandbox="elevated"','-c','approval_policy=never','-c','agents.enabled=false','-m',model,'-c','model_reasoning_effort=low','--json','--output-schema',str(schema),'--output-last-message',str(reply),'-']
        # Windows npm shim is invoked via its installed command launcher, not user-controlled shell text.
        if os.name=='nt' and Path(exe).suffix.lower() in {'.cmd','.bat'}:
            raise RuntimeError('Select the native codex.exe, not a batch shim')
        with log.open('wb') as f, (d/'stderr.txt').open('wb') as err:
            p=subprocess.run(args,input=prompt.encode('utf-8'),cwd=d,stdout=f,stderr=err,timeout=timeout)
        events=[json.loads(l) for l in log.read_text(encoding='utf-8-sig').splitlines() if l.strip()]
        completed=[e for e in events if e.get('type')=='turn.completed']
        write_json(d/'usage.json',{'exit_code':p.returncode,'turns':[e.get('usage',{}) for e in completed]})
        if p.returncode or len(completed)!=1 or any(e.get('type') in ('error','turn.failed') or e.get('item',{}).get('type') in ('command_execution','file_change','mcp_tool_call','web_search','collab_tool_call') for e in events): raise RuntimeError('Codex execution not accepted; inspect log, no retry')
        return read_json(reply)
    return repair

def main():
    a=argparse.ArgumentParser();a.add_argument('--site',type=Path,required=True);a.add_argument('--runner',type=Path,required=True);a.add_argument('--baseline-report',type=Path,required=True);a.add_argument('--browser',type=Path,required=True);a.add_argument('--out',type=Path,required=True);a.add_argument('--codex',required=True);a.add_argument('--max-attempts',type=int,choices=[1],default=1); ns=a.parse_args()
    source=ns.site.resolve();runner=ns.runner.resolve();out=ns.out.resolve();baseline=ns.baseline_report.resolve(); browser=ns.browser.resolve(); exe=Path(ns.codex).resolve()
    if out.is_relative_to(source) or source.is_relative_to(out) or out.exists(): a.error('use a new isolated output directory')
    if sha(runner)!=RUNNER_HASH or sha(baseline)!=REPORT_HASH: a.error('verified input hash mismatch')
    expected=read_json(baseline)['source_sha256']; original=snapshot(source)
    if original!=expected: a.error('source differs from verified baseline')
    if not browser.is_file() or not exe.is_file(): a.error('browser/native codex executable missing')
    if any(os.environ.get(k) for k in ('OPENAI_API_KEY','CODEX_API_KEY','OPENAI_BASE_URL')): a.error('external API configuration detected')
    auth=subprocess.run([str(exe),'login','status'],capture_output=True,text=True,timeout=20)
    if auth.returncode or 'chatgpt' not in (auth.stdout+auth.stderr).lower(): a.error('ChatGPT authentication not confirmed')
    out.mkdir(parents=True);site=out/'site';shutil.copytree(source,site);p=site/'index.html';data=p.read_bytes()
    if data.count(ORIGINAL.encode())!=1: a.error('fixture mutation target ambiguous')
    p.write_bytes(data.replace(ORIGINAL.encode(),BAD.encode(),1))
    def qa(i):
        dest=out/f'qa-{i}';p=subprocess.run([sys.executable,str(runner),'--site',str(site),'--out',str(dest),'--browser',str(browser),'--mode','http'],capture_output=True,timeout=120)
        (out/f'qa-{i}.log').write_bytes(p.stdout+p.stderr);r=read_json(dest/'qa-report.json');return qa_status(r,p.returncode,snapshot(site)),r
    result=execute_loop(site,out,qa,codex_adapter(str(exe),site,out,'gpt-6-luna',90),ns.max_attempts)
    if snapshot(source)!=original: result['status']='BLOCKED';result['reason']='original source integrity failed'
    # A correct repair must reproduce the known good baseline, not merely pass a weak test.
    if result['status']=='PASS' and snapshot(site)!=original: result['status']='FAIL';result['reason']='repair does not restore verified fixture exactly'
    result['original_unchanged']=snapshot(source)==original;result['adapter']='codex-luna-low';write_json(out/'loop-report.json',result)
    print(json.dumps({k:result[k] for k in ('status','reason','repair_attempts','original_unchanged')}));return {'PASS':0,'FAIL':1,'BLOCKED':2,'LIMIT':4}[result['status']]

if __name__=='__main__': sys.exit(main())
