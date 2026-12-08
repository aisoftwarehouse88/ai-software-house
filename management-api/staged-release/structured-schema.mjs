// Schema-first candidate for the fixed fictional role workflow, not a live dispatch entrypoint.
// Keep semantic checks in professional-validation-v2.mjs. No fallback to paid endpoints.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {nativeSpec} from './native-transport-v2.mjs';
import {createAdapter} from './codex-adapter-v3.mjs';
const string={type:'string'},enumerate=(...values)=>({type:'string',enum:values}),array=items=>({type:'array',items});
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const sections=['hero','services','process','contact'];
const tags=['section','div','h1','h2','h3','p','a','ul','ol','li','span','strong','article'];
const classes=['hero','split','stack','grid','card','eyebrow','lead','button','button-secondary','number','panel','quiet','accent','wide','center','feature','steps','section-head','pill','highlight'];
const node={anyOf:[string,object({tag:enumerate(...tags),classes:array(enumerate(...classes)),href:{anyOf:[{type:'null'},enumerate(...sections.map(s=>'#'+s))]},children:array({$ref:'#/$defs/node'})})]};
const schemas={pro_design:object({concept:string,audience:string,theme:enumerate('forest','navy','plum'),type:enumerate('editorial','modern'),heroLayout:enumerate('split','center'),sectionOrder:array(enumerate(...sections)),rationale:string}),pro_develop:{...object({title:string,description:string,sections:array(object({id:enumerate(...sections),nodes:array({$ref:'#/$defs/node'})}))}),$defs:{node}},pro_review:object({artifactSha256:string,verdict:enumerate('PASS','REVISE'),findings:array(object({severity:enumerate('critical','major','minor'),location:string,issue:string})),summary:string})};
export const schemaNames=Object.freeze(Object.keys(schemas));
export function schemaBytes(role){if(!Object.hasOwn(schemas,role))throw Error('invalid_schema_role');return Buffer.from(JSON.stringify(schemas[role])+'\n','utf8')}
export function schemaSpec(target,mode,ctx,root){const spec=nativeSpec(target,mode,ctx);if(!Object.hasOwn(schemas,mode))return spec;if(!path.isAbsolute(root))throw Error('invalid_schema_root');const file=path.join(root,mode+'.schema.json'),st=fs.lstatSync(file);if(st.isSymbolicLink()||!st.isFile()||st.size>20000||!fs.readFileSync(file).equals(schemaBytes(mode)))throw Error('schema_integrity_failed');if(spec.args.at(-1)!=='-')throw Error('invalid_prompt_transport');return {...spec,args:[...spec.args.slice(0,-1),'--output-schema',file,'-']};}
// A test-only adapter wrapper. It cannot resolve or invoke an installed CLI.
export function createSchemaFixtureAdapter({root,execute}){if(typeof execute!=='function')throw Error('fixture_required');return createAdapter({enabled:true,env:{},spec:(mode,_env,ctx)=>schemaSpec({command:'fixture-only',prefix:[]},mode,ctx,root),execute});}
