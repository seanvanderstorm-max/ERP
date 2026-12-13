import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {tenantEntitlementSnapshot} from './catalog.js';
import {tenantExportAuditHistory,tenantExportAuditHoldHistory,tenantExportAuditHoldCommand,tenantExportAuditRetentionHistory,tenantExportAuditRetentionCommand,tenantExportAuditRetentionPreview} from '../workspace-catalog/service.js';
import {ApiError} from '../domain/errors.js';

export function registerTenantEntitlements(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/tenant/entitlements',{preHandler:guard},request=>
    withScope(pool,context(request),client=>tenantEntitlementSnapshot(client,context(request)),true));
  app.get('/v1/tenant/export-audit',{preHandler:guard},request=>{
    const query=request.query as Record<string,unknown>;
    if(Object.keys(query).some(key=>!['limit','cursor'].includes(key))||
      Object.values(query).some(value=>typeof value!=='string'))
      throw new ApiError('INVALID_REQUEST',400,'Invalid tenant export audit parameters');
    return tenantExportAuditHistory(pool,context(request),{limit:query.limit,cursor:query.cursor});
  });
  app.get('/v1/tenant/export-audit/holds',{preHandler:guard},request=>{
    const query=request.query as Record<string,unknown>;
    if(Object.keys(query).some(key=>!['limit','cursor'].includes(key))||
      Object.values(query).some(value=>typeof value!=='string'))
      throw new ApiError('INVALID_REQUEST',400,'Invalid legal-hold history parameters');
    return tenantExportAuditHoldHistory(pool,context(request),{limit:query.limit,cursor:query.cursor});
  });
  app.post('/v1/tenant/export-audit/holds',{preHandler:guard},request=>
    tenantExportAuditHoldCommand(pool,context(request),request.body));
  app.get('/v1/tenant/export-audit/retention',{preHandler:guard},request=>{
    const query=request.query as Record<string,unknown>;
    if(Object.keys(query).some(key=>!['limit','cursor'].includes(key))||
      Object.values(query).some(value=>typeof value!=='string'))
      throw new ApiError('INVALID_REQUEST',400,'Invalid retention schedule history parameters');
    return tenantExportAuditRetentionHistory(pool,context(request),{limit:query.limit,cursor:query.cursor});
  });
  app.post('/v1/tenant/export-audit/retention',{preHandler:guard},request=>
    tenantExportAuditRetentionCommand(pool,context(request),request.body));
  app.get('/v1/tenant/export-audit/retention/preview',{preHandler:guard},request=>{
    const query=request.query as Record<string,unknown>;
    if(Object.keys(query).some(key=>!['scheduleId','limit','cursor','snapshotAt'].includes(key))||
      Object.values(query).some(value=>typeof value!=='string'))
      throw new ApiError('INVALID_REQUEST',400,'Invalid retention impact preview parameters');
    return tenantExportAuditRetentionPreview(pool,context(request),{scheduleId:query.scheduleId,limit:query.limit,cursor:query.cursor,snapshotAt:query.snapshotAt});
  });
}
