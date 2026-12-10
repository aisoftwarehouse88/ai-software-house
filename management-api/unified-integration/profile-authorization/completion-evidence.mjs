// Trusted local crash-gap evidence, not provider billing proof or an operator receipt import.
import {hash,validContext,validateReply,usageOK,ROLES} from './native-roles.mjs';
const check=(x,m)=>{if(!x)throw Error(m)};
export function verifyCompletion(db,row,marker){
 const c=JSON.parse(row.context), x=JSON.parse(marker.receipt);
 const ph=db.prepare('SELECT * FROM live_role_phases WHERE id=?').get(row.phase),p=ph&&JSON.parse(ph.spec);
 check(validContext(c)&&hash(c)===row.context_hash&&c.attempt===row.id&&c.project===row.project&&c.task===row.task&&ph&&hash(p)===ph.pin&&p.project===row.project&&p.task===row.task&&p.mode===row.mode&&p.intakePin===c.intakePin,'completion_context_integrity');
 check(marker.id===row.id&&marker.context_hash===row.context_hash&&hash(x)===marker.receipt_hash&&x.schema===1&&x.attempt===row.id&&x.phase===row.phase&&x.project===row.project&&x.task===row.task&&x.mode===row.mode&&x.contextHash===row.context_hash&&x.role===ROLES[c.stage]&&x.stage===c.stage&&x.artifact===c.artifact&&x.extraSpendAuthorizedMYR===0&&x.providerCharges===null&&Number.isSafeInteger(x.completedAt)&&x.completedAt>=row.started,'completion_receipt_integrity');
 check(['COMPLETED','INVALID_REPLY'].includes(x.status)&&usageOK(x.usage)&&typeof x.session==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x.session)&&x.duplicateSessionDigest===null&&x.engine?.login==='chatgpt'&&/^[a-f0-9]{64}$/.test(x.engine?.engineRelease??'')&&typeof x.engine.version==='string'&&typeof x.engine.model==='string','completion_not_known');
 if(row.mode==='native')check(x.engine.version==='0.174.0'&&x.engine.model==='gpt-6.2-sol'&&(p.profileBinding===undefined||/^[a-f0-9]{64}$/.test(p.profileBinding)&&x.engine.profileBinding===p.profileBinding),'completion_engine_pin');
 if(x.status==='COMPLETED'){check(x.reason===null,'completion_status');validateReply(c,x.reply)}else check(x.reason==='reply_validation'&&x.reply===null,'completion_status');
 check(!db.prepare('SELECT id FROM live_role_attempts WHERE session=? AND id!=?').get(x.session,row.id),'completion_duplicate_session');
 if(row.receipt!==null)check(row.receipt===marker.receipt&&row.receipt_hash===marker.receipt_hash&&row.session===x.session,'completion_committed_mismatch');else check(row.receipt_hash===null&&row.session===null,'completion_pending_integrity');
 return x;
}
