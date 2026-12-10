// Source candidate: independent local profile; never copy, open, export or log credentials.
import fs from 'node:fs';import path from 'node:path';import {randomUUID,createHash} from 'node:crypto';
const check=(v,m)=>{if(!v)throw Error(m)},sha=b=>createHash('sha256').update(b).digest('hex');
const CONFIG_BYTES=Buffer.from('model_provider = "openai"\nforced_login_method = "chatgpt"\ncli_auth_credentials_store = "file"\napproval_policy = "never"\nsandbox_mode = "read-only"\ncheck_for_update_on_startup = false\n[analytics]\nenabled = false\n[features]\napps = false\nhooks = false\nplugins = false\nfast_mode = false\nremote_plugin = false\n');
export const CONFIG_PIN=sha(CONFIG_BYTES);
export const configBytes=()=>Buffer.from(CONFIG_BYTES);
const idOK=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id);
function directory(p){const s=fs.lstatSync(p);check(s.isDirectory()&&!s.isSymbolicLink()&&fs.realpathSync(p)===p,'unsafe_profile_directory');return p}
function ensureChild(parent,name){directory(parent);const p=path.join(parent,name);try{fs.mkdirSync(p,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}return directory(p)}
function base(localAppData,create){check(path.isAbsolute(localAppData)&&path.resolve(localAppData)===localAppData,'profile_base_invalid');directory(localAppData);let p=localAppData;for(const n of ['AI-Software-House','codex-profiles'])p=create?ensureChild(p,n):directory(path.join(p,n));return p}
export function createProfile(localAppData){const parent=base(localAppData,true),id=randomUUID(),root=path.join(parent,id);fs.mkdirSync(root,{mode:0o700});const home=ensureChild(root,'home');fs.writeFileSync(path.join(home,'config.toml'),CONFIG_BYTES,{flag:'wx',mode:0o600,flush:true});return {id,configPin:CONFIG_PIN,credentialStore:'codex_managed_local_file',status:'AUTHORIZATION_REQUIRED',aclVerified:false};}
export function inspectProfile(localAppData,id){check(idOK(id),'profile_id_invalid');const root=directory(path.join(base(localAppData,false),id)),home=directory(path.join(root,'home'));check(fs.readdirSync(root).length===1,'profile_root_inventory');const file=path.join(home,'config.toml'),s=fs.lstatSync(file);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size===CONFIG_BYTES.length&&fs.realpathSync(file)===file&&fs.readFileSync(file).equals(CONFIG_BYTES),'profile_config_changed');
 // Only known inert credential/cache/log names permitted. No content read except pinned config.
 const allowed=new Set(['config.toml','auth.json','log','logs','tmp','models_cache.json','version.json','.codex-global-state.json','state_5.sqlite','state_5.sqlite-shm','state_5.sqlite-wal','logs_1.sqlite','logs_1.sqlite-shm','logs_1.sqlite-wal']);
 for(const n of fs.readdirSync(home)){check(allowed.has(n),'profile_unreviewed_entry');const p=path.join(home,n),st=fs.lstatSync(p);check(!st.isSymbolicLink()&&fs.realpathSync(p)===p&&(['log','logs','tmp'].includes(n)?st.isDirectory():st.isFile()&&st.nlink===1),'profile_untrusted_entry')}
 return {id,home,configPin:CONFIG_PIN,aclVerified:false};}
// A fresh profile per account selection; old profile never modified or deleted. No automatic login.
export function newAccountProfile(localAppData){return createProfile(localAppData)}
