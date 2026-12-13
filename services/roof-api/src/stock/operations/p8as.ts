import {id,positive,sha,type V} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {effectiveProduction,productionRow} from '../../production/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {decimal,positiveAmount,scaled,stockEvents} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,history,notFound,operation,pin,reference,type Definition,type Env} from './journal.js';
import {due,reserve,reservedState} from './reservations.js';

export const planAccess=['production:read','jobs:read','contracts:read','purchasing:read','material-receipts:read','delivery-resolution:read','documents:read'];
const line='record_scheduled_material_need',opening='establish_opening_stock';
async function approved(env:Env,value:V){
  exact(value,['id','revision','sha256']);
  const p=await productionRow(env.c,env.ctx,id(value.id),true);
  if(p.branchId!==env.branchId||p.kind!=='plan')return notFound();
  const effective=await effectiveProduction(env.c,p);
  if(!effective||effective.state!=='approved'||!positive(value.revision)||!sha(value.sha256)||effective.revision!==value.revision||proposalHash(effective)!==value.sha256)
    return conflict('Choose the currently approved schedule edition.');
  return effective;
}
export async function forecast(env:Env,stockId:string,cutoff:string,through:string){
  if(through<cutoff)return conflict('The planning horizon must end on or after the cutoff.');
  const lines=await stockEvents(env,stockId,[line,'revise_scheduled_material_need'],cutoff);
  const current=new Map(lines.map(e=>[e.recordId,e])),jobs=new Map<string,{quantity:bigint;lines:V[];commitments:V[];covered:bigint}>(),excluded:V[]=[];
  for(const e of current.values()){
    const plan=await productionRow(env.c,env.ctx,e.data.plan.id),approved=await effectiveProduction(env.c,plan);
    if(!approved||approved.state!=='approved'||proposalHash(approved)!==e.data.plan.sha256){excluded.push({line:pin(e),reason:'Schedule changed'});continue;}
    if(!approved.data.intervals.some((i:V)=>i.start.slice(0,10)<=through&&i.end.slice(0,10)>=cutoff))continue;
    const job=jobs.get(e.result.jobId)??{quantity:0n,lines:[],commitments:[],covered:0n};
    const {substituteIssues}=await import('./p8av.js');
    const supplied=await substituteIssues(env,e.recordId,cutoff);job.commitments.push(...supplied.sources);job.covered+=supplied.quantity;
    job.quantity+=scaled(e.result.baseQuantity);job.lines.push({line:pin(e),plan:e.data.plan,workPackage:e.data.workPackage});jobs.set(e.result.jobId,job);
  }
  for(const r of await stockEvents(env,stockId,[reserve,'reserve_seasonal_stock'],cutoff)){
    const job=jobs.get(r.result.jobId);if(!job)continue;
    if(r.action===reserve){
      const state=await reservedState(env,r,cutoff);if(!state||state.head.result.dueDate>through)continue;
      job.covered+=scaled(state.head.result.authorizedQuantity);job.commitments.push(pin(state.head));
    }else if(r.result.expiresOn>=cutoff){job.covered+=scaled(r.result.baseQuantity);job.commitments.push(pin(r));}
  }
  let scheduled=0n,covered=0n;
  const rows=Array.from(jobs,([jobId,j])=>{const applied=j.covered>j.quantity?j.quantity:j.covered;scheduled+=j.quantity;covered+=applied;
    return {jobId,scheduled:decimal(j.quantity),covered:decimal(applied),uncovered:decimal(j.quantity-applied),lines:j.lines,commitments:j.commitments};});
  return {cutoff,through,scheduled:decimal(scheduled),covered:decimal(covered),uncovered:decimal(scheduled-covered),excluded,rows};
}
const inputs=[operation('opening','Stock bin',opening,'opened'),field('plan','Approved production schedule','production_plan'),field('workPackage','Scheduled work package','work_package'),
  field('quantity','Required quantity','decimal'),field('effectiveDate','Requirement recorded on','date'),field('evidence','Material requirement reference','text')];
async function need(env:Env,d:V,prior?:V){
  const o=await pinnedOperation(env,d.opening,opening,'opened'),p=await approved(env,d.plan),key=reference(d.workPackage);
  if(!p.data.workPackages.some((w:V)=>w.key===key))return conflict('Select a work package from the approved schedule.');
  const day=date(d.effectiveDate),quantity=positiveAmount(d.quantity),evidence=reference(d.evidence),identity=proposalHash([p.jobId,o.stockId,stockTextKey(key)]);
  if(prior){if(prior.result.identity!==identity||day<prior.result.effectiveDate)return conflict('Keep the same job, work package and stock and use a current date.');}
  else await unused(env,line,identity);
  return {prior,stockId:o.stockId,status:'scheduled',data:{opening:pin(o),plan:d.plan,workPackage:key,quantity,effectiveDate:day,evidence},result:{identity,jobId:p.jobId,
    baseQuantity:quantity,baseUnit:o.result.baseUnit,effectiveDate:day,summary:quantity+' '+o.result.baseUnit+' scheduled for '+p.data.title+' / '+key+'.'}};
}
export const actions:Definition[]=[{phase:'P8AS',action:line,title:'Record a scheduled material requirement',access:planAccess,fields:inputs,execute:need},
  {phase:'P8AS',action:'revise_scheduled_material_need',title:'Revise a scheduled material requirement',access:planAccess,fields:[operation('requirement','Material requirement',line,'scheduled'),...inputs],
    async execute(env,d){return need(env,d,await pinnedOperation(env,d.requirement,line,'scheduled'));}},
  {phase:'P8AS',action:'forecast_scheduled_demand',title:'Forecast scheduled material demand',access:planAccess,fields:[operation('opening','Stock bin',opening,'opened'),field('cutoff','Planning cutoff','date'),field('through','Planning horizon','date')],
    async execute(env,d){const o=await pinnedOperation(env,d.opening,opening,'opened'),r=await forecast(env,o.stockId,date(d.cutoff),due(d.through));
      return {stockId:o.stockId,status:'forecast',data:{opening:pin(o),cutoff:r.cutoff,through:r.through},result:{...r,baseUnit:o.result.baseUnit,summary:r.scheduled+' scheduled, '+r.covered+' committed, '+r.uncovered+' uncovered.'}};}}];
