// Explicit, additive release upgrade for existing full-access hosted members.
// Never called by bootstrap-company or ordinary membership provisioning.
import {createHash,randomUUID} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {dexSubject} from './bootstrap-company.js';
import {operatingGrants} from './provision-identity.js';

// H1 members were provisioned before openings grants existed. Catch up only
// these explicitly authorized modules; every older grant must already remain.
const newPrefixes=['supplements:','claims:','job-identity:','bank-adjustment-shadow:','bank-adjustments:','bank-reviews:','bank-preparation:','openings:','disbursements:','disbursement-shadow:','supplier-statements:'];
export const managedReleaseGrants=operatingGrants.filter(g=>newPrefixes.some(p=>g.startsWith(p)));
export const requiredLegacyGrants=operatingGrants.filter(g=>!newPrefixes.some(p=>g.startsWith(p)));
type OwnerState={issuer:string;subject?:string;dexUserId?:string;operator?:string;reason?:string;grants?:unknown};
type CompanyState={tenantSlug:string;entityCode:string;entityName?:string;branches:{code:string;name?:string}[];owner:OwnerState};
export type ManagedTarget={issuer:string;subject:string;tenantId:string;entityId:string;branchIds:string[]};
export type ExistingManagedMember={id:string;issuer:string;provider_subject:string;tenant_id:string;entity_id:string;branch_ids:string[];grants:string[];disabled_at:unknown};
type UpgradeOptions={upgradeManagedFullAccess:true;operator:string;reason:string};
const stableId=(...parts:string[])=>{const h=createHash('sha256').update(parts.join('\u0000')).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
const nonempty=(v:unknown,max:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max;

export function managedTarget(state:CompanyState):ManagedTarget{
 if(!state||!/^[a-z0-9][a-z0-9-]{1,60}$/.test(state.tenantSlug??'')||!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(state.entityCode??'')||!Array.isArray(state.branches)||!state.branches.length||state.branches.some(b=>!b||!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(b.code??'')))throw Error('Explicit valid managed company state is required');
 const o=state.owner;
 if(!o||!nonempty(o.issuer,200)||Object.hasOwn(o,'grants'))throw Error('Custom owner.grants configurations cannot be upgraded as managed defaults');
 const issuer=new URL(o.issuer);
 if(issuer.username||issuer.password||issuer.hash||issuer.search||!['https:','http:'].includes(issuer.protocol))throw Error('Valid managed issuer required');
 const derived=o.dexUserId===undefined?undefined:dexSubject(o.dexUserId);
 const subject=o.subject??derived;
 if(!nonempty(subject,200)||(o.subject!==undefined&&derived!==undefined&&o.subject!==derived))throw Error('Unambiguous existing managed subject is required');
 return {issuer:o.issuer,subject,tenantId:stableId('tenant',state.tenantSlug),entityId:stableId('entity',state.tenantSlug,state.entityCode),branchIds:[...new Set(state.branches.map(b=>stableId('branch',state.tenantSlug,state.entityCode,b.code)))]};
}

export function managedGrantAddition(member:ExistingManagedMember|undefined,target:ManagedTarget):string[]{
 if(!member||member.issuer!==target.issuer||member.provider_subject!==target.subject||member.tenant_id!==target.tenantId||member.entity_id!==target.entityId)throw Error('The exact existing managed membership is required; no membership will be created');
 if(member.disabled_at!==null)throw Error('Disabled memberships cannot be upgraded');
 if(!Array.isArray(member.branch_ids)||!member.branch_ids.length||!Array.isArray(member.grants)||requiredLegacyGrants.some(g=>!member.grants.includes(g)))throw Error('Existing membership is not an eligible legacy full-access member');
 const existingBranches=new Set(member.branch_ids),stateBranches=new Set(target.branchIds);
 if(existingBranches.size!==stateBranches.size||[...stateBranches].some(b=>!existingBranches.has(b)))throw Error('Existing membership branch scope must exactly match managed state; narrower or custom scope is not upgraded');
 return managedReleaseGrants.filter(g=>!member.grants.includes(g));
}

export function assertManagedActiveBranches(target:ManagedTarget,activeBranches:string[]){
 if(!Array.isArray(activeBranches)||!activeBranches.length||activeBranches.some(b=>!target.branchIds.includes(b)))throw Error('Managed state and existing membership must cover every current active entity branch');
}

export function refreshArguments(args:string[]){
 if(args.length!==6||!/^\/state\/(?:company|member-[1-9][0-9]*)\.json$/.test(args[0]??'')||args[1]!=='--upgrade-managed-full-access'||args[2]!=='--operator'||args[4]!=='--reason'||!nonempty(args[3],200)||!nonempty(args[5],200))throw Error('Usage: node dist/scripts/refresh-hosted-grants.js /state/company.json --upgrade-managed-full-access --operator OPERATOR --reason REASON (member-N.json also allowed)');
 return {file:args[0]!,options:{upgradeManagedFullAccess:true,operator:args[3]!,reason:args[5]!} as UpgradeOptions};
}

export async function refreshHostedGrants(owner:Pool,state:CompanyState,options:UpgradeOptions){
 if(options?.upgradeManagedFullAccess!==true||!nonempty(options.operator,200)||!nonempty(options.reason,200))throw Error('Explicit upgrade flag, operator and reason required');
 const target=managedTarget(state),context={subject:options.operator,tenantId:target.tenantId,entityId:target.entityId,branchIds:target.branchIds,grants:[],requestId:randomUUID()};
 return withScope(owner,context,async c=>{
  const role=(await c.query("SELECT r.rolsuper,r.rolbypassrls,c.relowner=r.oid AS owns_members FROM pg_roles r JOIN pg_class c ON c.relname='identity_member' JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='roof_ops' WHERE r.rolname=current_user")).rows[0];
  if(!role||role.rolsuper||role.rolbypassrls||!role.owns_members)throw Error('A non-superuser, non-BYPASSRLS migration owner is required');
  const rows=await c.query('SELECT id,issuer,provider_subject,tenant_id,entity_id,branch_ids,grants,disabled_at FROM roof_ops.identity_member WHERE issuer=$1 AND provider_subject=$2 AND tenant_id=$3 AND entity_id=$4 FOR UPDATE',[target.issuer,target.subject,target.tenantId,target.entityId]);
  if(rows.rowCount!==1)throw Error('The exact existing managed membership is required; no membership will be created');
  const member=rows.rows[0] as ExistingManagedMember,added=managedGrantAddition(member,target);
  const activeBranches=(await c.query('SELECT id FROM roof_ops.branch WHERE tenant_id=$1 AND entity_id=$2 AND disabled_at IS NULL FOR SHARE',[target.tenantId,target.entityId])).rows.map(b=>String(b.id));
  assertManagedActiveBranches(target,activeBranches);
  if(!added.length)return {memberId:member.id,addedGrants:[],changed:false};
  // No replacement of scope, identity, existing/custom grants or enabled state.
  const updated=await c.query('UPDATE roof_ops.identity_member SET grants=grants || $1::text[] WHERE id=$2 AND issuer=$3 AND provider_subject=$4 AND tenant_id=$5 AND entity_id=$6 AND disabled_at IS NULL',[added,member.id,target.issuer,target.subject,target.tenantId,target.entityId]);
  if(updated.rowCount!==1)throw Error('The exact existing enabled membership was not updated');
  await c.query("INSERT INTO roof_ops.identity_audit(id,member_id,action,actor,reason) VALUES($1,$2,'membership.provision',$3,$4)",[randomUUID(),member.id,options.operator,'Managed full-access grant refresh: '+options.reason+'; added='+JSON.stringify(added)]);
  return {memberId:member.id,addedGrants:added,changed:true};
 });
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 let owner:Pool|undefined;
 try{
  const {file,options}=refreshArguments(process.argv.slice(2)),stat=await lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('A regular operator-managed state file is required');
  const state=JSON.parse(await readFile(file,'utf8')) as CompanyState;
  // Validate before opening database access. No credential/state contents are printed.
  managedTarget(state);
  owner=new Pool({connectionString:databaseEnvironment().migrationUrl});
  console.log(JSON.stringify(await refreshHostedGrants(owner,state,options)));
 }catch(error){console.error('Managed membership refresh refused. '+(error instanceof Error?error.message:'Invalid operator input'));process.exitCode=1;}
 finally{await owner?.end();}
}

