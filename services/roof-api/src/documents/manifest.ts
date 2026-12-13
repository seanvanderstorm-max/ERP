import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {stableJSON} from '../estimates/service.js';

export async function scopedDocumentManifest(c:PoolClient,ctx:RequestContext){
  requireGrant(ctx,'documents:export');requireGrant(ctx,'records:export');
  const branches=(await c.query('SELECT id FROM roof_ops.branch')).rows;
  if(branches.some(b=>!ctx.branchIds.some(id=>id.toLowerCase()===b.id)))throw new ApiError('FORBIDDEN',403,'Document backup requires all entity branches');
  const data:Record<string,unknown[]>={};
  for(const table of ['document','document_version','document_receipt','document_audit','document_rescan']){
    data[table]=(await c.query(`SELECT * FROM roof_ops.${table} ORDER BY ${table==='document_receipt'?'subject,key':table==='document_rescan'?'result_version_id':'id'}`)).rows;
  }
  // Retained rescan evidence binds the original quarantined version, the new
  // immutable bytes/verdict, the command receipt and its audit event.
  for(const p of data.document_rescan as any[]){
    const d=(data.document as any[]).find(x=>x.id===p.document_id),source=(data.document_version as any[]).find(x=>x.id===p.source_version_id),result=(data.document_version as any[]).find(x=>x.id===p.result_version_id);
    const receipt=(data.document_receipt as any[]).find(x=>x.subject===p.subject&&x.key===p.key),audits=(data.document_audit as any[]).filter(x=>x.action==='rescan'&&x.version_id===p.result_version_id);
    const {object_id:_,tenant_id:_tenant,entity_id:_entity,...publicVersion}=result??{};
    if(!d||!source||!result||source.document_id!==d.id||result.document_id!==d.id||source.number+1!==result.number||source.scan_state!=='quarantined'||!['clean','rejected'].includes(result.scan_state)||!result.scan_engine||result.created_by!==p.subject||source.sha256!==result.sha256||source.byte_length!==result.byte_length||source.filename!==result.filename||source.media_type!==result.media_type||!receipt||receipt.document_id!==d.id||receipt.response?.sourceVersionId!==source.id||stableJSON(receipt.response?.version)!==stableJSON(mapRow(publicVersion))||receipt.response?.document?.id!==d.id||receipt.response?.document?.revision!==result.number||audits.length!==1||audits[0].document_id!==d.id||audits[0].actor!==p.subject||audits[0].request_id!==p.request_id)throw new ApiError('CONTENT_INTEGRITY',503,'Rescan history integrity failed');
    const ownerType=d.job_id?'job_id':'inspection_id',ownerId=d.job_id??d.inspection_id;
    const hash=createHash('sha256').update(JSON.stringify({action:'rescan',ownerType,ownerId,documentId:d.id,sourceVersionId:source.id,expectedRevision:source.number})).digest('hex');
    if(receipt.request_hash!==hash)throw new ApiError('CONTENT_INTEGRITY',503,'Rescan command integrity failed');
  }
  if((data.document_audit as any[]).filter(x=>x.action==='rescan').length!==data.document_rescan!.length)throw new ApiError('CONTENT_INTEGRITY',503,'Rescan audit count mismatch');
  // Read one bounded object at a time rather than loading the whole content table.
  const versions=(await c.query('SELECT id,object_id,byte_length,sha256 FROM roof_ops.document_version ORDER BY id')).rows;
  const content:unknown[]=[];let byteCount=0;
  for(const version of versions){
    const row=(await c.query('SELECT bytes FROM roof_ops.document_content WHERE id=$1',[version.object_id])).rows[0];
    if(!row||!Buffer.isBuffer(row.bytes)||row.bytes.length!==version.byte_length||createHash('sha256').update(row.bytes).digest('hex')!==version.sha256)throw new ApiError('CONTENT_INTEGRITY',503,'Document backup integrity check failed');
    content.push({id:version.object_id,versionId:version.id,sha256:version.sha256,byteLength:row.bytes.length});byteCount+=row.bytes.length;
  }
  const objects=(await c.query('SELECT count(*)::int AS n FROM roof_ops.document_content')).rows[0].n;
  if(objects!==versions.length)throw new ApiError('CONTENT_INTEGRITY',503,'Unreferenced document content detected');
  data.document_content=content;
  return {sha256:createHash('sha256').update(JSON.stringify({tenantId:ctx.tenantId,entityId:ctx.entityId,data})).digest('hex'),documents:data.document!.length,versions:versions.length,bytes:byteCount};
}
export async function documentManifest(pool:Pool,ctx:RequestContext){return withScope(pool,ctx,c=>scopedDocumentManifest(c,ctx),true);}
