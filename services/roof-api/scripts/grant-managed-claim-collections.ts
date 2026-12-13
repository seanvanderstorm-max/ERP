// Explicit opt-in only. Never invoked by bootstrap or ordinary deployment.
// Grants no export capability and never changes identities or branch scope.
import {randomUUID} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {operatingGrants} from './provision-identity.js';
import {managedTarget,managedGrantAddition,assertManagedActiveBranches,type ExistingManagedMember,type ManagedTarget} from './refresh-hosted-grants.js';
import {dexSubject} from './bootstrap-company.js';

const collectionGrants=['claim-collections:read','claim-collections:write'] as const;
const nonempty=(v:unknown,max:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);

/** Select one exact configured Dex account within the company-managed scope. */
export function managedDexCollectionTarget(state:Parameters<typeof managedTarget>[0],env:NodeJS.ProcessEnv,email:string):ManagedTarget{
 if(!nonempty(email,200)||email.trim()!==email)throw Error('An exact configured account email is required');
 const target=managedTarget(state),slots=['DEX_OWNER','DEX_USER2','DEX_USER3','DEX_USER4','DEX_USER5'];
 const matches=slots.filter(slot=>typeof env[`${slot}_EMAIL`]==='string'&&env[`${slot}_EMAIL`]!.toLowerCase()===email.toLowerCase());
 if(matches.length!==1)throw Error('Exactly one configured Dex account must match the requested email');
 if(matches[0]==='DEX_OWNER')throw Error('The managed owner must be targeted through its own state');
 const userId=env[`${matches[0]}_USERID`];
 if(!nonempty(userId,120)||userId.trim()!==userId)throw Error('Configured Dex account identity is required');
 const reused=slots.filter(slot=>nonempty(env[`${slot}_EMAIL`],200)&&env[`${slot}_USERID`]===userId);
 const subject=dexSubject(userId);
 if(reused.length!==1||subject===target.subject)throw Error('Configured Dex account identity must be unique');
 return {...target,subject};
}

/** Validate an explicitly identified managed full-access member. */
export function managedCollectionGrantAddition(member:ExistingManagedMember|undefined,target:ManagedTarget){
 // Reuse the existing exact issuer/subject/entity/branch/disabled checks.
 managedGrantAddition(member,target);
 if(!member||operatingGrants.some(g=>!member.grants.includes(g)))throw Error('Existing membership is not managed full access');
 return collectionGrants.filter(g=>!member.grants.includes(g));
}

export function collectionGrantArguments(args:string[]){
 const dex=args.length===8&&args[6]==='--dex-email-env'&&args[7]==='ROOF_COLLECTION_TARGET_EMAIL';
 if(!(args.length===6||dex)||!/^\/state\/(?:company|member-[1-9][0-9]*)\.json$/.test(args[0]??'')||dex&&args[0]!=='/state/company.json'||args[1]!=='--grant-managed-claim-collections'||args[2]!=='--operator'||args[4]!=='--reason'||!nonempty(args[3],200)||!nonempty(args[5],200))throw Error('Explicit mounted state, claim-collection flag, operator and reason required');
 return {file:args[0]!,dexEmailFromEnv:dex,options:{grantManagedClaimCollections:true as const,operator:args[3]!,reason:args[5]!}};
}

export async function grantManagedClaimCollections(owner:Pool,state:Parameters<typeof managedTarget>[0],options:{grantManagedClaimCollections:true;operator:string;reason:string;targetDexEmail?:string}){
 if(options?.grantManagedClaimCollections!==true||!nonempty(options?.operator,200)||!nonempty(options?.reason,200))throw Error('Explicit grant flag, operator and reason required');
 const target=options.targetDexEmail===undefined?managedTarget(state):managedDexCollectionTarget(state,process.env,options.targetDexEmail);
 const context={subject:options.operator,tenantId:target.tenantId,entityId:target.entityId,branchIds:target.branchIds,grants:[],requestId:randomUUID()};
 return withScope(owner,context,async c=>{
  const role=(await c.query("SELECT r.rolsuper,r.rolbypassrls,c.relowner=r.oid AS owns_members FROM pg_roles r JOIN pg_class c ON c.relname='identity_member' JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='roof_ops' WHERE r.rolname=current_user")).rows[0];
  if(!role||role.rolsuper||role.rolbypassrls||!role.owns_members)throw Error('A non-superuser, non-BYPASSRLS migration owner is required');
  const rows=await c.query('SELECT id,issuer,provider_subject,tenant_id,entity_id,branch_ids,grants,disabled_at FROM roof_ops.identity_member WHERE issuer=$1 AND provider_subject=$2 AND tenant_id=$3 AND entity_id=$4 FOR UPDATE',[target.issuer,target.subject,target.tenantId,target.entityId]);
  if(rows.rowCount!==1)throw Error('The exact existing managed membership is required');
  const member=rows.rows[0] as ExistingManagedMember,added=managedCollectionGrantAddition(member,target);
  const active=(await c.query('SELECT id FROM roof_ops.branch WHERE tenant_id=$1 AND entity_id=$2 AND disabled_at IS NULL FOR SHARE',[target.tenantId,target.entityId])).rows.map(b=>String(b.id));
  assertManagedActiveBranches(target,active);
  if(!added.length)return {memberId:member.id,addedGrants:[],changed:false};
  const updated=await c.query('UPDATE roof_ops.identity_member SET grants=grants || $1::text[] WHERE id=$2 AND issuer=$3 AND provider_subject=$4 AND tenant_id=$5 AND entity_id=$6 AND disabled_at IS NULL',[added,member.id,target.issuer,target.subject,target.tenantId,target.entityId]);
  if(updated.rowCount!==1)throw Error('The exact existing enabled membership was not updated');
  await c.query("INSERT INTO roof_ops.identity_audit(id,member_id,action,actor,reason) VALUES($1,$2,'membership.provision',$3,$4)",[randomUUID(),member.id,options.operator,'Managed claim-collection access: '+options.reason+'; added='+JSON.stringify(added)]);
  return {memberId:member.id,addedGrants:added,changed:true};
 });
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 let owner:Pool|undefined;
 try{
  const {file,options,dexEmailFromEnv}=collectionGrantArguments(process.argv.slice(2)),stat=await lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('A regular operator-managed state file is required');
  const state=JSON.parse(await readFile(file,'utf8')) as Parameters<typeof managedTarget>[0];
  managedTarget(state);
  const targetDexEmail=dexEmailFromEnv?process.env.ROOF_COLLECTION_TARGET_EMAIL:undefined;
  if(dexEmailFromEnv&&!nonempty(targetDexEmail,200))throw Error('Explicit target account email environment is required');
  owner=new Pool({connectionString:databaseEnvironment().migrationUrl});
  console.log(JSON.stringify(await grantManagedClaimCollections(owner,state,{...options,...(targetDexEmail?{targetDexEmail}:{})})));
 }catch(error){console.error('Managed claim-collection grant refused. '+(error instanceof Error?error.message:'Invalid operator input'));process.exitCode=1;}
 finally{await owner?.end();}
}
