import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {commercialKinds,commercialQuery} from './commercial-search.js';
import {mapRow} from '../records/repository.js';

type Input={query?:unknown;kind?:unknown;cursor?:unknown;limit?:unknown;branch?:unknown};
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};

async function currentMember(c:PoolClient,ctx:RequestContext,grant:string,more:string[]=[]){
 for(const g of [grant,...more])requireGrant(ctx,g);if(!uuidPattern.test(ctx.subject))return fail('FORBIDDEN',403,'Current membership required');
 const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
 if(!member||!Array.isArray(member.grants)||[grant,...more].some(g=>!member.grants.includes(g)))return fail('FORBIDDEN',403,'Current membership required');
 const assigned=new Set((member.branch_ids as string[]).map(b=>b.toLowerCase()));
 return ctx.branchIds.map(b=>b.toLowerCase()).filter(b=>assigned.has(b));
}

/** Opens a result while membership, branch and record are locked together. */
export async function workspaceSearchOpen(pool:Pool,ctx:RequestContext,kind:unknown,id:unknown):Promise<Record<string,any>>{
 if(typeof kind!=='string'||(kind!=='jobs'&&kind!=='customers'&&kind!=='properties'&&!Object.hasOwn(commercialKinds,kind))||typeof id!=='string'||!uuidPattern.test(id))return fail('INVALID_REQUEST',400,'Invalid search result');
 const recordId=id.toLowerCase();
 return withScope(pool,ctx,async c=>{
  if(Object.hasOwn(commercialKinds,kind)){
   const grants=commercialKinds[kind]!.grants,branches=await currentMember(c,ctx,grants[0]!,grants.slice(1));
   const [r]=await commercialQuery(c,ctx,kind,branches,'',null,1,recordId);if(!r)return fail('NOT_FOUND',404,'The selected business record is unavailable.');
   return {id:r.id,revision:r.revision,versionId:r.version_id,name:r.name,description:r.description,facts:r.facts,branchId:r.branch_id};
  }
  const branches=await currentMember(c,ctx,kind+':read');
  if(kind==='properties'){
   const record=(await c.query('SELECT * FROM roof_ops.property WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 FOR SHARE',[ctx.tenantId,ctx.entityId,recordId])).rows[0];
   if(!record)return fail('NOT_FOUND',404,'Property not found');return mapRow(record);
  }
  if(kind==='customers'){
   const row=(await c.query('SELECT * FROM roof_ops.customer WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 FOR SHARE',[ctx.tenantId,ctx.entityId,recordId])).rows[0];
   if(!row)return fail('NOT_FOUND',404,'Record not found');return mapRow(row);
  }
  const before=(await c.query('SELECT id,branch_id FROM roof_ops.job WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND branch_id=ANY($4::uuid[])',[ctx.tenantId,ctx.entityId,recordId,branches])).rows[0];
  if(!before)return fail('NOT_FOUND',404,'Record not found');
  if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[before.branch_id])).rowCount)return fail('NOT_FOUND',404,'Record not found');
  const row=(await c.query('SELECT * FROM roof_ops.job WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 FOR SHARE',[ctx.tenantId,ctx.entityId,recordId])).rows[0];
  if(!row||row.branch_id!==before.branch_id||!branches.includes(row.branch_id.toLowerCase()))return fail('NOT_FOUND',404,'Record not found');
  return mapRow(row);
 });
}

/** A permission-filtered, live view. It does not infer data from other record types. */
export async function workspaceSearch(pool:Pool,ctx:RequestContext,input:Input){
 if(typeof input.query!=='string'||typeof input.kind!=='string')return fail('INVALID_REQUEST',400,'Search query and kind are required');
 const query=input.query.trim(),kind=input.kind;
 if(query.length<2||query.length>100||/[\x00-\x1f\x7f]/.test(query))return fail('INVALID_REQUEST',400,'Search text must contain 2 to 100 valid characters');
 if(kind!=='jobs'&&kind!=='customers'&&kind!=='properties'&&!Object.hasOwn(commercialKinds,kind))return fail('INVALID_REQUEST',400,'Unsupported search kind');
 if(input.cursor!==undefined&&(typeof input.cursor!=='string'||!uuidPattern.test(input.cursor)))return fail('INVALID_REQUEST',400,'Invalid search cursor');
 if(input.limit!==undefined&&(typeof input.limit!=='number'||!Number.isSafeInteger(input.limit)||input.limit<1||input.limit>50))return fail('INVALID_REQUEST',400,'Search limit must be 1 to 50');
 const branch=input.branch===undefined||input.branch===null?null:typeof input.branch==='string'&&uuidPattern.test(input.branch)?input.branch.toLowerCase():fail('INVALID_REQUEST',400,'Invalid list branch');
 if(branch&&['customers','properties'].includes(kind))return fail('INVALID_REQUEST',400,'The directory has no branch filter');
 const limit=input.limit===undefined?25:input.limit as number,cursor=typeof input.cursor==='string'?input.cursor.toLowerCase():null,grant=kind+':read';
 return withScope(pool,ctx,async c=>{
  if(Object.hasOwn(commercialKinds,kind)){
   const grants=commercialKinds[kind]!.grants,branches=await currentMember(c,ctx,grants[0]!,grants.slice(1));
   if(branch&&!branches.includes(branch))return fail('FORBIDDEN',403,'The saved branch is unavailable.');
   const rows=await commercialQuery(c,ctx,kind,branches,query,cursor,limit+1,undefined,branch);
   const items=rows.slice(0,limit).map(r=>({id:r.id,revision:r.revision,versionId:r.version_id,name:r.name,description:r.description,branchId:r.branch_id}));
   return {items,nextCursor:rows.length>limit?items.at(-1)!.id:null};
  }
  let branches=await currentMember(c,ctx,grant);
  if(branch){if(!branches.includes(branch))return fail('FORBIDDEN',403,'The saved branch is unavailable.');branches=[branch];}
  if(kind==='properties'){
   const r=await c.query(`SELECT id,revision,address_line1 AS name,concat_ws(', ',city,state_code,postal_code) AS description FROM roof_ops.property
     WHERE tenant_id=$1 AND entity_id=$2 AND ($3::uuid IS NULL OR id>$3) AND strpos(lower(concat_ws(' ',address_line1,city,state_code,postal_code)),lower($4))>0
     ORDER BY id LIMIT $5 FOR SHARE`,[ctx.tenantId,ctx.entityId,cursor,query,limit+1]);
   const items=r.rows.slice(0,limit);return {items,nextCursor:r.rows.length>limit?items.at(-1)!.id:null};
  }
  if(kind==='jobs'){
   const found=(await c.query(`SELECT j.id,j.branch_id FROM roof_ops.job j JOIN roof_ops.branch b ON b.tenant_id=j.tenant_id AND b.entity_id=j.entity_id AND b.id=j.branch_id WHERE j.tenant_id=$1 AND j.entity_id=$2 AND j.branch_id=ANY($3::uuid[]) AND b.disabled_at IS NULL AND ($4::uuid IS NULL OR j.id>$4) AND (strpos(lower(j.name),lower($5))>0 OR strpos(lower(j.number),lower($5))>0) ORDER BY j.id LIMIT $6`,[ctx.tenantId,ctx.entityId,branches,cursor,query,limit+1])).rows;
   const items=[];for(const candidate of found.slice(0,limit)){
    const branch=(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[candidate.branch_id])).rows[0];if(!branch)return fail('SEARCH_CHANGED',409,'Search results changed; refresh and try again');
    const row=(await c.query(`SELECT id,branch_id,name,number,state,revision,(strpos(lower(name),lower($2))>0 OR strpos(lower(number),lower($2))>0) AS matches FROM roof_ops.job WHERE id=$1 FOR SHARE`,[candidate.id,query])).rows[0];
    if(!row||!row.matches||row.branch_id!==candidate.branch_id||!branches.includes(row.branch_id.toLowerCase()))return fail('SEARCH_CHANGED',409,'Search results changed; refresh and try again');
    items.push({id:row.id,branchId:row.branch_id,name:row.name,number:row.number,state:row.state,revision:row.revision});
   }
   return {items,nextCursor:found.length>limit?items.at(-1)!.id:null};
  }
  const found=(await c.query(`SELECT id FROM roof_ops.customer WHERE tenant_id=$1 AND entity_id=$2 AND ($3::uuid IS NULL OR id>$3) AND strpos(lower(display_name),lower($4))>0 ORDER BY id LIMIT $5`,[ctx.tenantId,ctx.entityId,cursor,query,limit+1])).rows;
  const items=[];for(const candidate of found.slice(0,limit)){
   const row=(await c.query('SELECT id,display_name,revision,(strpos(lower(display_name),lower($2))>0) AS matches FROM roof_ops.customer WHERE id=$1 FOR SHARE',[candidate.id,query])).rows[0];
   if(!row||!row.matches)return fail('SEARCH_CHANGED',409,'Search results changed; refresh and try again');
   items.push({id:row.id,displayName:row.display_name,revision:row.revision});
  }
  return {items,nextCursor:found.length>limit?items.at(-1)!.id:null};
 });
}
