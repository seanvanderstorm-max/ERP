import type {PoolClient} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {ApiError} from '../../domain/errors.js';

// The caller has already intersected the session's grants and branches with current membership.
export async function stockFinanceContext(c:PoolClient,member:RequestContext):Promise<RequestContext>{
  if(!member.grants.includes('finance:entity'))return member;
  const {financeScope}=await import('../../finance/service.js');
  try{
    await financeScope(c,member);
    return member;
  }catch(error){
    if(!(error instanceof ApiError)||error.status!==403)throw error;
    return {...member,grants:member.grants.filter(grant=>grant!=='finance:entity')};
  }
}
