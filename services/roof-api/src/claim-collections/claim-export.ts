import {createHash,randomUUID} from 'node:crypto';
import {open,unlink,type FileHandle} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import type {FastifyReply} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {claimJob,claimMember,claimRetained} from '../claims/service.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {verifiedClaimObservations} from './manifest.js';

const maxBytes = 32 * 1024 * 1024;
const timeoutMs = 120_000;
const forbidden = () => new ApiError('FORBIDDEN',403,'Current collection export access required');

async function authorizeClaim(client:PoolClient,ctx:RequestContext,claimId:string,lock:boolean) {
  const current = await claimMember(client,ctx,'claim-collections:export',lock);
  requireGrant(current,'claim-collections:read');
  const row = (await client.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1 AND branch_id=ANY($2::uuid[])'+(lock?' FOR SHARE':''),[claimId,current.branchIds])).rows[0];
  if (!row) throw new ApiError('NOT_FOUND',404,'Claim not found');
  const claim = mapRow(row);
  const job = await claimJob(client,current,String(claim.jobId),'claim-collections:export',lock);
  const source = claim.source as Record<string,unknown> | undefined;
  if (job.branchId!==claim.branchId || !source || ['branchId','customerId','propertyId'].some(key=>source[key]!==job[key]) ||
      !Number.isSafeInteger(source.revision) || Number(source.revision)<1 || Number(source.revision)>job.revision)
    throw new ApiError('CLAIM_INTEGRITY',503,'Claim history is inconsistent');
  await claimRetained(client,claim);
  return {current,branchId:String(claim.branchId)};
}

async function capture(pool:Pool,ctx:RequestContext,claimId:string,file:FileHandle,signal:AbortSignal) {
  const hash = createHash('sha256');
  let bytes=0,recordCount=0,versionCount=0;
  async function write(line:object) {
    signal.throwIfAborted();
    const buffer=Buffer.from(JSON.stringify(line)+'\n','utf8');
    bytes+=buffer.length;
    if(bytes>maxBytes) throw new ApiError('EXPORT_TOO_LARGE',413,'This claim export exceeds 32 MiB');
    await file.writeFile(buffer);
    hash.update(buffer);
  }
  const exportId=randomUUID();
  return withScope(pool,ctx,async client=>{
    await client.query("SET LOCAL statement_timeout='15s'");
    const {current,branchId}=await authorizeClaim(client,ctx,claimId,false);
    await write({type:'metadata',format:'roofus-claim-collection-observations-v1',claimId,description:'staff_reported_unverified',financialEffect:'none'});
    for await(const line of verifiedClaimObservations(client,current,claimId,signal)){
      await write(line);
      if(line.type==='observation')recordCount++;else versionCount++;
    }
    signal.throwIfAborted();
    const sha256=hash.digest('hex');
    await client.query(`INSERT INTO roof_ops.claim_collection_export_audit
      (tenant_id,entity_id,export_id,member_id,claim_id,branch_id,record_count,version_count,bytes,sha256)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [ctx.tenantId,ctx.entityId,exportId,ctx.subject,claimId,branchId,recordCount,versionCount,bytes,sha256]);
    return {exportId,branchId,bytes,recordCount,sha256};
  },'repeatable-read');
}

export async function deliverClaimExport(pool:Pool,ctx:RequestContext,claimId:string,
  reauthenticate:()=>Promise<RequestContext>,reply:FastifyReply) {
  const abort=new AbortController();
  const disconnect=()=>{if(!reply.raw.writableFinished)abort.abort();};
  reply.raw.once('close',disconnect);
  const timer=setTimeout(()=>abort.abort(),timeoutMs);
  timer.unref();
  const filename=join(tmpdir(),'roofus-collection-'+randomUUID()+'.ndjson');
  let file:FileHandle|undefined,linked=false;
  try {
    file=await open(filename,'wx+',0o600);
    linked=true;
    // The service runs on Linux. Unlink immediately so a crash cannot leave a customer file.
    if(process.platform!=='win32'){await unlink(filename);linked=false;}
    const captured=await capture(pool,ctx,claimId,file,abort.signal);
    const current=await reauthenticate();
    if(current.subject!==ctx.subject||current.tenantId!==ctx.tenantId||current.entityId!==ctx.entityId)throw forbidden();
    await withScope(pool,current,async client=>{
      await client.query("SET LOCAL lock_timeout='4s'");
      await client.query("SET LOCAL statement_timeout='15s'");
      const {branchId}=await authorizeClaim(client,current,claimId,true);
      if(branchId!==captured.branchId)throw forbidden();
      abort.signal.throwIfAborted();
      const stream=file!.createReadStream({start:0,autoClose:false});
      reply.hijack();
      reply.raw.writeHead(200,{
        'content-type':'application/x-ndjson',
        'content-disposition':`attachment; filename="claim-${claimId}-collection-observations.ndjson"`,
        'content-length':String(captured.bytes),
        'cache-control':'no-store', 'x-content-type-options':'nosniff','referrer-policy':'no-referrer',
        'x-content-sha256':captured.sha256,'x-export-id':captured.exportId,
        'x-export-record-count':String(captured.recordCount)
      });
      // Hold active membership, branch, job and claim locks through the last HTTP write.
      try { await pipeline(stream,reply.raw,{signal:abort.signal}); }
      finally { stream.destroy(); }
    });
  } finally {
    clearTimeout(timer);
    reply.raw.off('close',disconnect);
    try {await file?.close();} finally {if(linked)await unlink(filename);}
  }
}
