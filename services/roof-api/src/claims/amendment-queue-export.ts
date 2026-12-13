import {createHash,randomUUID} from 'node:crypto';
import {open,unlink,type FileHandle} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {stableJSON} from '../estimates/service.js';
import {corrupt} from './amendment-base.js';
import {queueCount,queueFilter,queueFormat,queueRows} from './amendment-authority-queue.js';

type Filter=ReturnType<typeof queueFilter>;
export async function captureQueue(c:PoolClient,q:Filter,write?:(text:string)=>Promise<void>,signal?:AbortSignal){
  const count=await queueCount(c,q),hash=createHash('sha256');
  const canonical=stableJSON({format:queueFormat,...q,count,items:[]});
  const at=canonical.indexOf('"items":[]')+'"items":['.length;
  // The canonical prefix and suffix are identical to hashing a single object with the complete items array.
  const prefix=canonical.slice(0,at),tail=canonical.slice(at);
  hash.update(prefix);if(write)await write(prefix);
  let cursor:string|null=null,seen=0;
  while(seen<count){
    signal?.throwIfAborted();
    const rows=await queueRows(c,q,cursor,50);if(!rows.length)return corrupt();
    const chunk=(seen?',':'')+rows.map(stableJSON).join(',');hash.update(chunk);if(write)await write(chunk);
    seen+=rows.length;cursor=rows.at(-1)!.amendmentId;
  }
  signal?.throwIfAborted();if(seen!==count)return corrupt();hash.update(tail);
  if(write)await write(tail.slice(0,-1));
  return {...q,count,sha256:hash.digest('hex')};
}
export async function exportQueue(c:PoolClient,ctx:RequestContext,q:Filter,expected:string,signal:AbortSignal){
  const exportId=randomUUID(),path=join(tmpdir(),'roofus-customer-authority-'+exportId+'.json'),content=createHash('sha256');
  const captured=(await c.query('SELECT transaction_timestamp() AS time')).rows[0].time.toISOString() as string;
  let file:FileHandle|undefined,ownsFile=false,bytes=0;
  try{
    file=await open(path,'wx+',0o600);ownsFile=true;
    if(process.platform!=='win32'){await unlink(path);ownsFile=false;}
    const write=async(text:string)=>{const b=Buffer.from(text,'utf8');await file!.writeFile(b);bytes+=b.length;content.update(b);};
    const result=await captureQueue(c,q,write,signal);
    if(result.sha256!==expected)throw new ApiError('AUTHORITY_QUEUE_CHANGED',409,'The filtered queue changed. Review a fresh export preview.');
    await write(',"sha256":'+JSON.stringify(result.sha256)+',"exportId":'+JSON.stringify(exportId)+',"capturedAt":'+JSON.stringify(captured)+'}\n');
    const sha=content.digest('hex');signal.throwIfAborted();
    await c.query(`INSERT INTO roof_ops.customer_authority_queue_export_audit(tenant_id,entity_id,branch_id,export_id,member_id,status_filter,search_filter,
      item_count,snapshot_sha256,content_sha256,byte_length,captured_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [ctx.tenantId,ctx.entityId,q.branchId,exportId,ctx.subject,q.status,q.search,result.count,result.sha256,sha,bytes,captured]);
    return {file,path:ownsFile?path:null,exportId,snapshot:result.sha256,sha,bytes};
  }catch(error){await file?.close();if(ownsFile)await unlink(path).catch(()=>{});throw error;}
}
type Captured=Awaited<ReturnType<typeof exportQueue>>;
export async function discardQueue(capture:Captured){
  await capture.file.close();if(capture.path)await unlink(capture.path).catch(()=>{});
}
export function queueAttachment(capture:Captured){
  const stream=capture.file.createReadStream({start:0,autoClose:true});
  if(capture.path){const path=capture.path;stream.once('close',()=>{void unlink(path).catch(()=>{});});}
  return stream;
}
