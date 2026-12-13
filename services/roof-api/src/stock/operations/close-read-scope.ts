import type {PoolClient} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {ApiError} from '../../domain/errors.js';
import {financeMember} from '../../finance/service.js';
import {commercialAccess} from '../../service-commercial/records.js';
export const closeOperations=new Set(['prepare_cross_workflow_reconciliation','review_cross_workflow_reconciliation','reproduce_cross_workflow_reconciliation']);
export async function mayReadClose(c:PoolClient,ctx:RequestContext){
  if(!ctx.grants.includes('finance:entity'))return false;
  try{await financeMember(c,ctx,'finance:read',false);await commercialAccess(c,ctx);return true;}
  catch(e){if(e instanceof ApiError&&e.status===403)return false;throw e;}
}
