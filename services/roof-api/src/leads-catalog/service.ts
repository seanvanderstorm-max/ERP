import type {Pool,PoolClient} from 'pg';
import {assertContext,requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {leadListColumns} from '../crm/lead-list.js';

const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const sorted=(values:string[])=>[...new Set(values)].sort();

// The scoped member and branch locks require a writable transaction even though
// this read-only API does not write business data. Both page and digest use the
// same repeatable-read snapshot.
async function snapshot<T>(pool:Pool,ctx:RequestContext,fn:(client:PoolClient)=>Promise<T>):Promise<T>{
 assertContext(ctx);const c=await pool.connect();let broken:Error|undefined;
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await c.query("SET LOCAL TIME ZONE 'UTC'");
  await c.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[ctx.tenantId,ctx.entityId]);
  const result=await fn(c);await c.query('COMMIT');return result;
 }catch(e){try{await c.query('ROLLBACK');}catch(x){broken=x instanceof Error?x:new Error('Rollback failed');}throw e;}
 finally{c.release(broken);}
}

async function currentAuthority(c:PoolClient,ctx:RequestContext){
 requireGrant(ctx,'leads:read');
 if(!uuidPattern.test(ctx.subject))return fail('FORBIDDEN',403,'Current membership required');
 const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
 if(!member||!Array.isArray(member.grants)||!member.grants.includes('leads:read')||!Array.isArray(member.branch_ids))return fail('FORBIDDEN',403,'Current membership required');
 const allowed=new Set(member.grants as string[]),assigned=new Set((member.branch_ids as string[]).map(x=>x.toLowerCase()));
 const grants=sorted(ctx.grants.filter(x=>allowed.has(x))),branchIds=sorted(ctx.branchIds.map(x=>x.toLowerCase()).filter(x=>assigned.has(x)));
 if(!branchIds.length)return fail('FORBIDDEN',403,'Current branch access required');
 for(const id of branchIds)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[id])).rowCount)return fail('CATALOG_CHANGED',409,'Branch access changed. Refresh the workspace.');
 return {subject:ctx.subject.toLowerCase(),tenantId:ctx.tenantId.toLowerCase(),entityId:ctx.entityId.toLowerCase(),branchIds,grants};
}

async function fingerprint(c:PoolClient,ctx:RequestContext,branchIds:string[]){
 const digest=(await c.query(`SELECT encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),'' ORDER BY t.id),''),'UTF8')),'hex') AS fingerprint FROM roof_ops.lead t WHERE t.tenant_id=$1 AND t.entity_id=$2 AND t.branch_id=ANY($3::uuid[])`,[ctx.tenantId,ctx.entityId,branchIds])).rows[0]?.fingerprint;
 if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))return fail('CATALOG_INVALID',503,'Lead catalog could not be verified.');
 return digest as string;
}

export async function leadsCatalog(pool:Pool,ctx:RequestContext,input:{limit?:unknown;cursor?:unknown}={}){
 if(input.cursor!==undefined&&(typeof input.cursor!=='string'||!uuidPattern.test(input.cursor)))return fail('INVALID_REQUEST',400,'Invalid catalog cursor');
 if(input.limit!==undefined&&(typeof input.limit!=='string'||!/^[1-9]\d{0,2}$/.test(input.limit)||Number(input.limit)>500))return fail('INVALID_REQUEST',400,'Catalog limit must be 1 to 500');
 const limit=input.limit===undefined?500:Number(input.limit),cursor=typeof input.cursor==='string'?input.cursor.toLowerCase():null;
 return snapshot(pool,ctx,async c=>{
  const scope=await currentAuthority(c,ctx),catalogFingerprint=await fingerprint(c,ctx,scope.branchIds);
  const rows=(await c.query(`SELECT ${leadListColumns}
    FROM roof_ops.lead l WHERE l.tenant_id=$1 AND l.entity_id=$2 AND l.branch_id=ANY($3::uuid[])
      AND ($4::uuid IS NULL OR l.id>$4) ORDER BY l.id LIMIT $5`,[ctx.tenantId,ctx.entityId,scope.branchIds,cursor,limit+1])).rows;
  const records=rows.slice(0,limit).map(mapRow);
  return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null,catalogFingerprint,scope};
 });
}

export async function leadsCatalogCheck(pool:Pool,ctx:RequestContext){
 return snapshot(pool,ctx,async c=>{const scope=await currentAuthority(c,ctx);return {scope,catalogFingerprint:await fingerprint(c,ctx,scope.branchIds)};});
}

export async function leadResponseReconciliation(pool:Pool,ctx:RequestContext,input:Record<string,unknown>){
 const {day,zone,cursor,asOf}=input;
 if(Object.keys(input).some(k=>!['day','zone','cursor','asOf'].includes(k))||typeof day!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)throw new ApiError('INVALID_REQUEST',400,'A valid reporting day is required');
 if(typeof zone!=='string'||zone.length>100)throw new ApiError('INVALID_REQUEST',400,'Time zone required');
 try{new Intl.DateTimeFormat('en-US',{timeZone:zone});}catch{throw new ApiError('INVALID_REQUEST',400,'Unknown time zone');}
 if(cursor!==undefined&&(typeof cursor!=='string'||!uuidPattern.test(cursor)||!asOf))throw new ApiError('INVALID_REQUEST',400,'Invalid report cursor');
 if(asOf!==undefined&&(typeof asOf!=='string'||!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(asOf)||!Number.isFinite(Date.parse(asOf))))throw new ApiError('INVALID_REQUEST',400,'Invalid cutoff');
 return snapshot(pool,ctx,async c=>{
  const scope=await currentAuthority(c,ctx);
  const boundary=(await c.query("SELECT ($1::date::timestamp AT TIME ZONE $2) AS starting, (($1::date+1)::timestamp AT TIME ZONE $2) AS ending, date_trunc('milliseconds',clock_timestamp()) AS now, (clock_timestamp() AT TIME ZONE $2)::date::text AS today",[day,zone])).rows[0];
  if(day>boundary.today)throw new ApiError('INVALID_REQUEST',400,'Choose today or an earlier reporting day');
  const latest=Math.min(boundary.ending.getTime(),boundary.now.getTime()),instant=typeof asOf==='string'?Date.parse(asOf):latest;
  if(instant<boundary.starting.getTime()||instant>latest||(day<boundary.today&&instant!==boundary.ending.getTime()))throw new ApiError('INVALID_REQUEST',400,'The cutoff and reporting day differ');
  const cutoff=new Date(instant).toISOString();
  const sql=`WITH population AS MATERIALIZED (
    SELECT l.id,last.after_snapshot->>'title' AS title,last.after_snapshot->>'stageCode' AS stage,
      EXISTS(SELECT 1 FROM roof_ops.lead_activity a WHERE a.tenant_id=l.tenant_id AND a.entity_id=l.entity_id AND a.lead_id=l.id AND a.created_at<$4
        AND a.contact_outcome IS NOT NULL AND NOT EXISTS(SELECT 1 FROM roof_ops.lead_activity x WHERE x.tenant_id=l.tenant_id AND x.entity_id=l.entity_id AND x.corrects_contact_id=a.id AND x.created_at<$4)) AS contacted,
      EXISTS(SELECT 1 FROM roof_ops.lead_activity a WHERE a.tenant_id=l.tenant_id AND a.entity_id=l.entity_id AND a.lead_id=l.id AND a.created_at<$4
        AND a.before_snapshot->>'stageCode' IN ('won','lost') AND a.after_snapshot->>'stageCode' NOT IN ('won','lost')) AS reopened
    FROM roof_ops.lead l LEFT JOIN LATERAL (
      SELECT a.after_snapshot FROM roof_ops.lead_activity a WHERE a.tenant_id=l.tenant_id AND a.entity_id=l.entity_id AND a.lead_id=l.id AND a.created_at<$4
      ORDER BY (a.after_snapshot->>'revision')::integer DESC LIMIT 1
    ) last ON true
    WHERE l.tenant_id=$1 AND l.entity_id=$2 AND l.branch_id=ANY($3::uuid[]) AND l.created_at<$4
  ), groups AS (
    SELECT coalesce(stage,'unknown') AS stage,count(*)::int AS total,count(*) FILTER(WHERE contacted)::int AS contacted,count(*) FILTER(WHERE reopened)::int AS reopened FROM population GROUP BY 1
  ), page AS (
    SELECT * FROM population WHERE ($5::uuid IS NULL OR id>$5) ORDER BY id LIMIT 26
  )
  SELECT coalesce((SELECT json_agg(groups ORDER BY stage) FROM groups),'[]') AS groups,
     coalesce((SELECT json_agg(page ORDER BY id) FROM page),'[]') AS records`;
  const {rows:[result]}=await c.query(sql,[ctx.tenantId,ctx.entityId,scope.branchIds,cutoff,cursor??null]);
  const records=result.records.slice(0,25);
  return {day,zone,asOf:cutoff,groups:result.groups,records,nextCursor:result.records.length>25?records.at(-1).id:null};
 });
}
