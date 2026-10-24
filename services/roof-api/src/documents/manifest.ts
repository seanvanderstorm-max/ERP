import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';

export async function scopedDocumentManifest(c:PoolClient,ctx:RequestContext){
  requireGrant(ctx,'documents:export');requireGrant(ctx,'records:export');
  const branches=(await c.query('SELECT id FROM roof_ops.branch')).rows;
  if(branches.some(b=>!ctx.branchIds.some(id=>id.toLowerCase()===b.id)))throw new ApiError('FORBIDDEN',403,'Document backup requires all entity branches');
  const data:Record<string,unknown[]>={};
  for(const table of ['document','document_version','document_receipt','document_audit']){
    data[table]=(await c.query(`SELECT * FROM roof_ops.${table} ORDER BY ${table==='document_receipt'?'subject,key':'id'}`)).rows;
  }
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
