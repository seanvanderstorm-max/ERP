import {financeRetained} from '../../finance/packet.js';
import {mapRow} from '../../records/repository.js';
import {conflict} from '../count-journal.js';
import {table,type Env} from './journal.js';

export async function stockPeriods(env:Env,day:string){
  const {rows}=await env.c.query("SELECT r.* FROM roof_ops.finance_record r JOIN roof_ops.finance_version v ON v.record_id=r.id AND v.number=r.effective_revision "+
    "WHERE r.kind='period' AND v.snapshot#>>'{data,startsOn}'<=$1 AND v.snapshot#>>'{data,endsOn}'>=$1 ORDER BY r.id FOR SHARE OF r",[day]);
  const result=[];
  for(const row of rows){
    const retained=await financeRetained(env.c,mapRow(row)),effective=retained.effective!;
    const s=effective.snapshot,d=s.data;
    result.push({id:s.id,revision:s.revision,sha256:effective.sha256,state:d.requestedState,profileId:d.profileId,startsOn:d.startsOn,endsOn:d.endsOn,current:retained.root.state==='accepted'});
  }
  return result;
}
export async function entryPeriod(env:Env,stockId:string,day:string){
  if((await stockPeriods(env,day)).some(r=>r.state==='closed'))return conflict('This financial period is closed. Record a correction in an open period.');
  const sealed=await env.c.query('SELECT 1 FROM '+table+" WHERE branch_id=$1 AND stock_id=$2 AND operation='seal_stock_valuation_cutoff' AND event#>>'{result,cutoff}'>=$3 LIMIT 1",
    [env.branchId,stockId,day]);
  if(sealed.rowCount)return conflict('A retained inventory cutoff covers that date. Choose an open correction period.');
}
