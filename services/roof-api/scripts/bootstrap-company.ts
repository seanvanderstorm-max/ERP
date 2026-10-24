// First-run company bootstrap for a hosted RoofUs instance.
// Creates the tenant, legal entity and branches (idempotently) and provisions the first
// owner membership for an OIDC subject. Usage (owner credentials via MIGRATION_DATABASE_URL):
//   node dist/scripts/bootstrap-company.js company.json
// company.json: {tenantSlug, entityCode, entityName, branches:[{code,name}], owner:{issuer, dexUserId | subject, operator, reason}}
// With Dex static passwords the OIDC subject is derived from the configured userID; pass
// `subject` instead when another identity provider is used.
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {seedInspectionChecklist} from '../src/inspections/service.js';
import {provisionMembership,operatingGrants} from './provision-identity.js';
/** Dex encodes `sub` as base64url(protobuf IDTokenSubject{user_id, conn_id}) without padding. */
export function dexSubject(userId:string,connId='local'){if(typeof userId!=='string'||!userId.trim()||userId.length>120)throw Error('Dex userId required');const field=(tag:number,value:string)=>{const b=Buffer.from(value,'utf8');if(b.length>127)throw Error('Dex field too long');return Buffer.concat([Buffer.from([tag,b.length]),b]);};return Buffer.concat([field(0x0a,userId),field(0x12,connId)]).toString('base64url');}
type Branch={code:string;name:string};
type Input={tenantSlug:string;entityCode:string;entityName:string;branches:Branch[];owner:{issuer:string;dexUserId?:string|undefined;subject?:string|undefined;operator:string;reason:string;grants?:string[]}};
const slugPattern=/^[a-z0-9][a-z0-9-]{1,60}$/,codePattern=/^[A-Z0-9][A-Z0-9-]{0,19}$/;
// Stable ids derived from the slug/codes so repeated runs find the same rows.
const stableId=(...parts:string[])=>{const h=createHash('sha256').update(parts.join('\u0000')).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
export async function bootstrapCompany(owner:Pool,input:Input){
 if(!slugPattern.test(input?.tenantSlug??'')||!codePattern.test(input?.entityCode??'')||typeof input.entityName!=='string'||!input.entityName.trim()||!Array.isArray(input.branches)||!input.branches.length||input.branches.some(b=>!codePattern.test(b?.code??'')||typeof b.name!=='string'||!b.name.trim()))throw Error('tenantSlug, entityCode, entityName and at least one branch {code,name} are required');
 const o=input.owner;if(!o||typeof o.issuer!=='string')throw Error('owner.issuer required');const subject=o.subject??(o.dexUserId?dexSubject(o.dexUserId):undefined);if(!subject)throw Error('owner.subject or owner.dexUserId required to derive the OIDC subject');
 const tenantId=stableId('tenant',input.tenantSlug),entityId=stableId('entity',input.tenantSlug,input.entityCode),branchIds=input.branches.map(b=>stableId('branch',input.tenantSlug,input.entityCode,b.code));
 const context={subject:o.operator,tenantId,entityId,branchIds,grants:[],requestId:randomUUID()};
 await withScope(owner,context,async c=>{
  await c.query('INSERT INTO roof_ops.tenant(id,slug) VALUES($1,$2) ON CONFLICT DO NOTHING',[tenantId,input.tenantSlug]);
  await c.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[tenantId,entityId,input.entityCode,input.entityName.trim()]);
  await seedInspectionChecklist(c,tenantId,entityId);
  for(const [i,b] of input.branches.entries())await c.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[tenantId,entityId,branchIds[i],b.code,b.name.trim()]);
  await c.query("INSERT INTO roof_ops.lead_stage(tenant_id,entity_id,code,label,position) SELECT $1,$2,code,label,position FROM (VALUES('new','New',10),('contacted','Contacted',20),('qualified','Qualified',30),('won','Won',40),('lost','Lost',50)) AS s(code,label,position) ON CONFLICT DO NOTHING",[tenantId,entityId]);
 });
 const existing=await withScope(owner,context,async c=>(await c.query('SELECT id FROM roof_ops.identity_member WHERE issuer=$1 AND provider_subject=$2 AND tenant_id=$3 AND entity_id=$4',[o.issuer,subject,tenantId,entityId])).rows[0]);
 const memberId=existing?.id??(await provisionMembership(owner,{issuer:o.issuer,subject,tenantId,entityId,branchIds,grants:o.grants??[...operatingGrants],operator:o.operator,reason:o.reason})).id;
 return {tenantId,entityId,branchIds,subject,memberId,created:!existing};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==3){console.error('Usage: node dist/scripts/bootstrap-company.js company.json');process.exit(2);}
 const owner=new Pool({connectionString:databaseEnvironment().migrationUrl});
 try{const result=await bootstrapCompany(owner,JSON.parse(await readFile(resolve(process.argv[2]!),'utf8')));console.log(JSON.stringify(result,null,2));}
 finally{await owner.end();}
}
