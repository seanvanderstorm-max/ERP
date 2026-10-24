import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {RecordKind,RecordRow} from '../domain/records.js';
export type AuditInput={kind:RecordKind;record:RecordRow;action:'create'|'update';commandId:string;beforeRevision:number|null};
export async function appendAudit(c:PoolClient,ctx:RequestContext,input:AuditInput):Promise<string>{
  const id=randomUUID();
  await c.query('INSERT INTO roof_ops.audit_event(tenant_id,entity_id,id,object_kind,object_id,action,actor_id,request_id,before_revision,after_revision,command_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [ctx.tenantId,ctx.entityId,id,input.kind,input.record.id,input.action,ctx.subject,ctx.requestId,input.beforeRevision,input.record.revision,input.commandId]);
  return id;
}
