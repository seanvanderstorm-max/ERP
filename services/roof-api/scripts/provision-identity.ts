import {issuanceWorkerGrants} from '../src/purchasing/issuance.js';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {processingWorkerGrants} from '../src/takeoffs/processing.js';
import {extractionWorkerGrants} from '../src/extraction/service.js';
import {uuidPattern} from '../src/auth/context.js';

export const operatingGrants=['supplements:read','supplements:write','claims:read','claims:write','job-identity:read','job-identity:write','job-identity:review','job-identity:apply','bank-adjustment-shadow:read','bank-adjustment-shadow:write','bank-adjustment-shadow:submit','bank-adjustment-shadow:review','bank-adjustment-shadow:post','bank-adjustment-shadow:export','bank-adjustments:read','bank-adjustments:write','bank-adjustments:review','bank-adjustments:export','bank-reviews:read','bank-reviews:write','bank-reviews:review','bank-reviews:export','bank-preparation:read','bank-preparation:write','bank-preparation:review','bank-preparation:export','supplier-statements:read','supplier-statements:write','supplier-statements:review','supplier-statements:export','disbursement-shadow:read','disbursement-shadow:write','disbursement-shadow:submit','disbursement-shadow:review','disbursement-shadow:post','disbursement-shadow:export','disbursements:read','disbursements:write','disbursements:submit','disbursements:review','disbursements:void','disbursements:export','openings:read','openings:write','openings:review','openings:export','statements:read','statements:write','statements:review','statements:export','cash-shadow:read','cash-shadow:write','cash-shadow:submit','cash-shadow:review','cash-shadow:post','cash-shadow:export','cash:read','cash:write','cash:submit','cash:review','cash:void','cash:export','ar-shadow:read','ar-shadow:write','ar-shadow:submit','ar-shadow:review','ar-shadow:post','ar-shadow:export','billing:read','billing:write','billing:submit','billing:review','billing:void','billing:export','shadow:read','shadow:write','shadow:submit','shadow:review','shadow:post','shadow:export','payables:read','payables:write','payables:submit','payables:review','payables:review-tax','payables:void','payables:export','finance:read','finance:entity','finance:write','finance:submit','finance:review','finance:close','finance:reopen','finance:void','finance:export','handoff:read','handoff:write','handoff:submit','handoff:review','handoff:review-exceptions','handoff:void','handoff:export','cost:read','cost:write','cost:submit','cost:review','cost:review-exceptions','cost:void','cost:export','completion:read','completion:write','completion:submit','completion:review','completion:review-exceptions','completion:void','completion:export','field:read','field:write','field:submit','field:review','field:review-exceptions','field:void','field:export','production:read','production:write','production:manage-crews','production:submit','production:approve','production:override','production:export','delivery-resolution:read','delivery-resolution:write','delivery-resolution:submit','delivery-resolution:accept','delivery-resolution:void','delivery-resolution:export','material-receipts:read','material-receipts:write','material-receipts:submit','material-receipts:accept','material-receipts:void','material-receipts:export','purchasing:authorize','purchasing:issue','purchasing:read','purchasing:manage-vendors','purchasing:write','purchasing:submit','purchasing:prepare','purchasing:export','scope:read','customers:read','customers:create','customers:update','properties:read','properties:create','properties:update','jobs:read','jobs:create','jobs:update','records:export','documents:read','documents:upload','documents:delete','documents:export','leads:read','leads:create','leads:update','leads:configure','leads:export','inspections:read','inspections:create','inspections:update','inspections:review','inspections:configure','inspections:export','estimates:read','estimates:create','estimates:update','estimates:submit','estimates:approve','estimates:export','proposals:read','proposals:create','proposals:update','proposals:submit','proposals:prepare','proposals:export','deliveries:read','deliveries:create','deliveries:authorize','deliveries:dispatch','deliveries:withdraw','deliveries:export','contracts:read','contracts:create','contracts:accept','contracts:convert','contracts:void','contracts:export','jobs:link-contract','takeoffs:read','takeoffs:create','takeoffs:update','takeoffs:process','takeoffs:review','takeoffs:export','estimates:bind-takeoff','takeoffs:cancel-processing','takeoffs:extract'] as const;
// Sensitive claim-collection permissions are explicit opt-ins, not part of the
// default owner bootstrap or the existing managed grant refresh.
export const optionalOperatingGrants=['claim-collections:read','claim-collections:write','claim-collections:export','commercial-schedules:read','commercial-schedules:write','commercial-schedules:submit','commercial-schedules:review','tenant.audit:hold','tenant.audit:review'] as const;
type Provision={issuer:string;subject:string;tenantId:string;entityId:string;branchIds:string[];grants:string[];operator:string;reason:string};
export async function provisionMembership(owner:Pool,input:Provision){
  const allowed=['issuer','subject','tenantId','entityId','branchIds','grants','operator','reason'];
  if(!input||Object.keys(input).some(k=>!allowed.includes(k))||allowed.some(k=>!(k in input)))throw Error('Explicit membership fields required');
  if(!['issuer','subject','operator','reason'].every(k=>typeof input[k as keyof Provision]==='string'&&String(input[k as keyof Provision]).trim().length>0&&String(input[k as keyof Provision]).length<=200))throw Error('Issuer, subject, operator and reason required (maximum 200 characters)');
  const issuer=new URL(input.issuer);if(issuer.username||issuer.password||issuer.hash||issuer.search||!['https:','http:'].includes(issuer.protocol))throw Error('Invalid issuer');
  if(!uuidPattern.test(input.tenantId)||!uuidPattern.test(input.entityId)||!Array.isArray(input.branchIds)||!input.branchIds.length||!input.branchIds.every(b=>typeof b==='string'&&uuidPattern.test(b))||!Array.isArray(input.grants)||!input.grants.length||!input.grants.every(g=>[...operatingGrants,...optionalOperatingGrants,...processingWorkerGrants,...extractionWorkerGrants,...issuanceWorkerGrants].includes(g)))throw Error('Explicit valid scope and allowed operating grants required');
  const id=randomUUID(),branches=[...new Set(input.branchIds.map(b=>b.toLowerCase()))],grants=[...new Set(input.grants)];
  const context={subject:input.operator,tenantId:input.tenantId,entityId:input.entityId,branchIds:branches,grants:[],requestId:randomUUID()};
  return withScope(owner,context,async client=>{
    const available=await client.query('SELECT id FROM roof_ops.branch WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL',[branches]);
    if(available.rowCount!==branches.length)throw Error('Every branch must be active and belong to the assigned entity');
    await client.query('INSERT INTO roof_ops.identity_member(id,issuer,provider_subject,tenant_id,entity_id,branch_ids,grants) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,input.issuer,input.subject,input.tenantId,input.entityId,branches,grants]);
    await client.query("INSERT INTO roof_ops.identity_audit(id,member_id,action,actor,reason) VALUES($1,$2,'membership.provision',$3,$4)",[randomUUID(),id,input.operator,input.reason]);
    return {id};
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  let pool:Pool|undefined;
  try{
    if(process.argv.length!==3)throw Error('Explicit membership JSON path required');
    pool=new Pool({connectionString:databaseEnvironment().migrationUrl});
    const result=await provisionMembership(pool,JSON.parse(await readFile(resolve(process.argv[2]!),'utf8')));
    console.log(`Membership provisioned: ${result.id}`);
  }catch{console.error('Membership provisioning refused. Check the explicit JSON fields, operator database access and scope.');process.exitCode=1;}
  finally{await pool?.end();}
}



