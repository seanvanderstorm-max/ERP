import {bad,id,wording,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {getRecord} from '../../records/repository.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,history,notFound,pin,reference,table,type Definition,type Env} from './journal.js';
import {receiptLayer} from './layers.js';
import {children,jobAccess} from './reservations.js';
export const pickActions=['pick_reserved_stock','pick_from_bin','record_short_pick'];
export const issueFields=[{...field('pick','Picked material','operation'),referenceActions:pickActions,referenceStatuses:['picked']},field('quantity','Issue quantity','decimal'),
  field('costCode','Job cost code','text'),field('effectiveDate','Job issue date','date'),field('evidence','Field issue reference','text')];
export async function issuePick(env:Env,d:V,action:string){
  const raw=(await history(env.c,env.branchId,id(d.pick?.recordId))).at(-1)?.event;if(!raw)return notFound();
  if(!pickActions.includes(raw.operation))return conflict('Select a material pick.');
  const pick=await pinnedOperation(env,d.pick,raw.operation,'picked'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
  const code=wording(d.costCode,60,'the job cost code');if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/.test(code))return bad('Enter a valid job cost code.');
  const job=await getRecord(env.c,env.ctx,'jobs',pick.result.jobId) as V;
  if(job.branchId!==env.branchId||job.state==='archived'||day<pick.result.effectiveDate)return conflict('Choose an active job and an issue date after the pick.');
  const used=(await children(env,'pick',pick.recordId,['issue_picked_stock','replay_field_scan'])).reduce((n,e)=>n+scaled(e.result.baseQuantity),0n);
  if(scaled(q)>scaled(pick.result.pickedQuantity)-used)return conflict('The requested issue exceeds physically picked and unissued material.');
  const identity=proposalHash([pick.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
  const stockId=pick.result.fromStockId,applied=await effect(env,stockId,day,'delta',change({usable:'-'+q}));
  // Allocate traceable receipt stock first. The remaining units are covered by the bin's opening or another evidenced stock movement.
  const rs=(await env.c.query('SELECT record_id,revision FROM '+table+" WHERE branch_id=$1 AND event->>'action'='receive_purchase_stock' AND event#>>'{result,effectiveDate}'<=$2 ORDER BY entry_sequence",[env.branchId,day])).rows;
  const layerChanges=[];let unassigned=scaled(q);
  for(const r of rs){
    if(unassigned===0n)break;
    const receipt=(await history(env.c,env.branchId,r.record_id,r.revision)).at(-1)!.event;
    if(stockTextKey(receipt.result.baseUnit)!==stockTextKey(pick.result.baseUnit)||stockTextKey(receipt.result.stock.itemCode)!==stockTextKey(pick.result.stock.itemCode))continue;
    const free=scaled(await receiptLayer(env,receipt,stockId,day)),take=free<unassigned?free:unassigned;
    if(take>0n){layerChanges.push({receiptId:receipt.recordId,stockId,quantity:decimal(-take)});unassigned-=take;}
  }
  return {stockId,status:'issued',data:{pick:pin(pick),reservation:pick.data.reservation,quantity:q,costCode:code,effectiveDate:day,evidence},
    result:{...applied,identity,layerChanges,otherSourceQuantity:decimal(unassigned),jobId:job.id,jobRevision:job.revision,costCode:code,commitmentChange:'-'+q,
      baseQuantity:q,baseUnit:pick.result.baseUnit,effectiveDate:day,remainingPick:decimal(scaled(pick.result.pickedQuantity)-used-scaled(q)),
      summary:'Issued '+q+' '+pick.result.baseUnit+' to '+job.number+' / '+code+'.'}};
}
export const issue:Definition={phase:'P8AC',action:'issue_picked_stock',title:'Issue picked stock to a job',access:jobAccess,fields:issueFields,
  execute:(env,d)=>issuePick(env,d,'issue_picked_stock')};
