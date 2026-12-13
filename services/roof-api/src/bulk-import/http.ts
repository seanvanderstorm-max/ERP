import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {bulkImport,bulkImportMapped,bulkImportReviewedProperties,bulkImportReviewedJobs,bulkImportPlannedProperties,bulkImportPlannedJobs} from './service.js';
import {reviewReceiptOverlaps} from './receipt-overlap.js';
import {reviewBulkRelationships} from './relationship-review.js';
import {tenantDataExport} from '../workspace-catalog/service.js';

export function registerBulkImport(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 app.get('/v1/bulk/export',{preHandler:guard},request=>{
  const query=request.query as Record<string,unknown>;
  if(Object.keys(query).some(key=>!['kind','limit','afterId'].includes(key))||
     Object.values(query).some(value=>typeof value!=='string')||typeof query.kind!=='string')
    throw new ApiError('INVALID_REQUEST',400,'Invalid tenant export page');
  return tenantDataExport(pool,context(request),query.kind,{limit:query.limit,afterId:query.afterId});
 });
 app.post('/v1/bulk/review-relationships',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return reviewBulkRelationships(pool,context(request),request.body);
 });
 app.post('/v1/bulk/review-receipt-overlaps',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return reviewReceiptOverlaps(pool,context(request),request.body);
 });
 app.post('/v1/bulk/import',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return bulkImport(pool,context(request),request.body);
 });
 app.post('/v1/bulk/import-mapped',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return bulkImportMapped(pool,context(request),request.body);
 });
 app.post('/v1/bulk/import-reviewed-properties',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return bulkImportReviewedProperties(pool,context(request),request.body);
 });
 app.post('/v1/bulk/import-reviewed-jobs',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return bulkImportReviewedJobs(pool,context(request),request.body);
 });
 app.post('/v1/bulk/import-planned-properties',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return bulkImportPlannedProperties(pool,context(request),request.body);
 });
 app.post('/v1/bulk/import-planned-jobs',{preHandler:guard},async request=>{
  if(Object.keys(request.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');
  return bulkImportPlannedJobs(pool,context(request),request.body);
 });
}
