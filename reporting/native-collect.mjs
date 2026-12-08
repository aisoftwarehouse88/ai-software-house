import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {fileURLToPath} from "node:url";
import {parseSession,summarize,selfTest} from "./native-core.mjs";
const dir=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(process.argv[2]||path.join(os.homedir(),"AI-Software-House"));
if(!fs.statSync(root).isDirectory())throw Error("Invalid project root");
const sessionRoot=path.join(process.env.CODEX_HOME||path.join(os.homedir(),".codex"),"sessions");
const rows=[];
function scan(d){
 for(const entry of fs.readdirSync(d,{withFileTypes:true})){
  const p=path.join(d,entry.name);
  if(entry.isSymbolicLink())continue;
  if(entry.isDirectory())scan(p);
  else if(entry.isFile()&&entry.name.endsWith(".jsonl")){
   try{
    if(fs.statSync(p).size>64*1024*1024){rows.push({status:"oversized_unclassified"});continue;}
    rows.push(parseSession(fs.readFileSync(p,"utf8").split(/\r?\n/),root));
   }catch{rows.push({status:"read_error"});}
  }
 }
}
const tests=selfTest();
scan(sessionRoot);
const config=JSON.parse(fs.readFileSync(path.join(dir,"input.json"),"utf8"));
const repair={"id":"018-repair-1","thread":"01a25123-ca7a-7461-8414-097123aadf84","scope":"stillform","role":"repair","model":"gpt-6-luna","input":17068,"cached":0,"output":37,"reasoning":0,"total":17105};
const report=summarize(rows,[...config.ledger,repair],config.rates.models);
report.rate_as_of=config.rates.as_of;
report.tests=tests;
console.log(JSON.stringify(report,null,2));
if(report.reconciliation.mismatch.length||report.reconciliation.unmatched.length||report.duplicates.length||Object.keys(report.excluded).some(k=>!["outside_or_unclassified","unclassified"].includes(k)))process.exitCode=2;
