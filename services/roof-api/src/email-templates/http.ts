import {randomUUID} from 'node:crypto';
import type {FastifyInstance, FastifyRequest} from 'fastify';
import type {Pool, PoolClient} from 'pg';
import {uuidPattern, type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';

const route = '/v1/me/collection-email-templates';
const ids = ['supplement-possible', 'supplement-submitted', 'final-approved-invoice'];
const grants = ['billing:read', 'cash:read'];
const emptyQuery = {type:'object', additionalProperties:false};
const params = {type:'object', required:['templateId'], additionalProperties:false,
  properties:{templateId:{type:'string',enum:ids}}};
const revision = {type:'string',pattern:uuidPattern.source};
const saveBody = {type:'object', additionalProperties:false, required:['subject','body','expectedVersion'],
  properties:{subject:{type:'string',minLength:1,maxLength:200},body:{type:'string',minLength:1,maxLength:10000},
    expectedVersion:{anyOf:[revision,{type:'null'}]}}};
const resetBody = {type:'object', additionalProperties:false, required:['expectedVersion'],properties:{expectedVersion:revision}};
type Wording = {subject:string;body:string;expectedVersion:string|null};
const fields = 'template_id AS "templateId", subject, body, version';
const ownTemplate = 'tenant_id=$1 AND entity_id=$2 AND member_id=$3 AND template_id=$4';
const conflict = () => new ApiError('TEMPLATE_CHANGED',409,'Your saved wording changed. Reload it before saving again.');
const forbidden = () => new ApiError('FORBIDDEN',403,'Billing or payment workspace access is required.');

function withMember<T>(pool:Pool,ctx:RequestContext,work:(client:PoolClient)=>Promise<T>) {
  if (!uuidPattern.test(ctx.subject) || !grants.some(g=>ctx.grants.includes(g))) throw forbidden();
  return withScope(pool,ctx,async client=>{
    // Recheck the active membership and hold it through this transaction.
    const member = await client.query(
      "SELECT set_config('app.email_template_member_id',id::text,true) FROM roof_ops.lock_processing_member($1) WHERE grants && $2::text[]",
      [ctx.subject,grants.filter(g=>ctx.grants.includes(g))]);
    if (member.rowCount !== 1) throw forbidden();
    return work(client);
  });
}

export function registerMemberEmailTemplates(app:FastifyInstance,pool:Pool,
  guard:(req:FastifyRequest)=>Promise<void>,context:(req:FastifyRequest)=>RequestContext) {
  app.get(route,{preHandler:guard,schema:{querystring:emptyQuery}},req=>{
    const ctx=context(req);
    return withMember(pool,ctx,async client=>({templates:(await client.query(
      'SELECT '+fields+' FROM roof_ops.member_email_template WHERE tenant_id=$1 AND entity_id=$2 AND member_id=$3 ORDER BY template_id',
      [ctx.tenantId,ctx.entityId,ctx.subject])).rows}));
  });
  app.put(route+'/:templateId',{preHandler:guard,schema:{params,querystring:emptyQuery,body:saveBody}},req=>{
    const ctx=context(req),{templateId}=req.params as {templateId:string};
    const {subject,body,expectedVersion}=req.body as Wording;
    if (!subject.trim() || !body.trim() || /[\u0000-\u001f\u007f]/.test(subject) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) {
      throw new ApiError('INVALID_REQUEST',400,'Enter a one-line subject and a message.');
    }
    return withMember(pool,ctx,async client=>{
      const values=[ctx.tenantId,ctx.entityId,ctx.subject,templateId,subject,body,randomUUID()];
      const result = expectedVersion === null
        ? await client.query('INSERT INTO roof_ops.member_email_template (tenant_id,entity_id,member_id,template_id,subject,body,version) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING '+fields,values)
        : await client.query('UPDATE roof_ops.member_email_template SET subject=$5,body=$6,version=$7 WHERE '+ownTemplate+' AND version=$8 RETURNING '+fields,[...values,expectedVersion]);
      if (result.rowCount!==1) throw conflict();
      return {template:result.rows[0]};
    });
  });
  app.delete(route+'/:templateId',{preHandler:guard,schema:{params,querystring:emptyQuery,body:resetBody}},req=>{
    const ctx=context(req),{templateId}=req.params as {templateId:string};
    const {expectedVersion}=req.body as {expectedVersion:string};
    return withMember(pool,ctx,async client=>{
      const result=await client.query('DELETE FROM roof_ops.member_email_template WHERE '+ownTemplate+' AND version=$5',
        [ctx.tenantId,ctx.entityId,ctx.subject,templateId,expectedVersion]);
      if (result.rowCount!==1) throw conflict();
      return {reset:true};
    });
  });
}
