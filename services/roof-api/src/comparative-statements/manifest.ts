import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {financeMember} from '../finance/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {table} from './model.js';
import {loadComparison} from './service.js';
export async function comparisonPreservation(c:PoolClient,ctx:RequestContext){
  const ids=(await c.query('SELECT workbook_id FROM '+table+' WHERE revision=1 ORDER BY workbook_id')).rows;
  if(!ids.length)return null;
  const now=await financeMember(c,ctx,'finance:export',false),workbooks=[];
  for(const row of ids){
    const env=await loadComparison(c,now,row.workbook_id);
    const commands=(await c.query('SELECT request_key,request_sha256,command FROM '+table+' WHERE workbook_id=$1 ORDER BY revision',[row.workbook_id])).rows;
    workbooks.push({id:env.workbookId,events:env.history,commands});
  }
  return {workbooks,sha256:proposalHash(workbooks)};
}
