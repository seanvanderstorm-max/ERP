import {date} from '../../claims/amendment-base.js';
import {zone} from '../../production/calculation.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {field,operation,pin,reference,type Definition} from './journal.js';
import {jobSource} from './p8n.js';
import {assetField,sourceEquipment} from './p8bp.js';
import {related} from './p8bt.js';
import {metering} from './p8bw.js';
import {cents,roundedRatio} from './stock-value-math.js';
import {financialRead,moneyReview,moneyWrite} from './stock-value-position.js';

export const rateAction='propose_equipment_hourly_rate',internalCharge='apply_equipment_hourly_rate',rateAccess=[...financialRead,'jobs:read'];
const localDay=(iso:string,timeZone:string)=>{
  const parts=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(iso));
  const get=(key:string)=>parts.find(p=>p.type===key)!.value;
  return get('year')+'-'+get('month')+'-'+get('day');
};
export const actions:Definition[]=[{
  phase:'P8CF',action:rateAction,title:'Propose an internal equipment rate',access:rateAccess,actionGrants:moneyWrite,
  fields:[assetField(),field('hourlyCents','Internal hourly rate','money'),field('from','Effective from','date'),field('through','Effective through','date'),
    field('timeZone','Billing time zone','text'),field('evidence','Rate authority','text')],
  async execute(env,d){
    const a=await sourceEquipment(env,d.equipment),from=date(d.from),through=date(d.through),hourly=cents(d.hourlyCents),timeZone=zone(d.timeZone);
    if(through<from||hourly<=0n)return conflict('Enter a positive hourly rate and an effective date range.');
    const terms={equipmentId:a.recordId,from,through,hourlyCents:String(hourly),timeZone,evidence:reference(d.evidence)};
    return {status:'proposed',data:{equipment:pin(a),...terms},result:{...terms,summary:'Proposed internal rate for '+a.result.asset.tag+'.'}};
  }
},{
  phase:'P8CF',action:'approve_equipment_hourly_rate',title:'Approve an internal equipment rate',review:true,access:rateAccess,actionGrants:moneyReview,
  fields:[operation('proposal','Proposed equipment rate',rateAction,'proposed'),field('review','Rate approval evidence','text')],
  async execute(env,d){
    const p=await pinnedOperation(env,d.proposal,rateAction,'proposed'),r=p.result;
    if(p.actor===env.ctx.subject)return conflict('A second person must approve the equipment rate.');
    if((await related(env,rateAction,r.equipmentId)).some(e=>e.status==='approved'&&e.result.from<=r.through&&r.from<=e.result.through))
      return conflict('An approved rate already covers part of this effective period.');
    return {prior:p,status:'approved',data:{proposal:pin(p),review:reference(d.review)},result:{...r,summary:'Approved internal equipment rate.'}};
  }
},{
  phase:'P8CF',action:internalCharge,title:'Apply measured equipment hours to a job',review:true,access:rateAccess,actionGrants:moneyReview,
  fields:[operation('rate','Approved internal rate',rateAction,'approved'),operation('usage','Measured usage',metering,'recorded'),field('jobId','Receiving job','job'),
    field('hours','Hours assigned to this job','decimal'),field('evidence','Usage allocation reference','text')],
  async execute(env,d){
    const rate=await pinnedOperation(env,d.rate,rateAction,'approved'),usage=await pinnedOperation(env,d.usage,metering,'recorded'),job=await jobSource(env,d.jobId),r=rate.result,u=usage.result;
    const first=localDay(u.start,r.timeZone),day=localDay(new Date(Date.parse(u.end)-1).toISOString(),r.timeZone);
    if(r.equipmentId!==u.equipmentId||r.from>first||r.through<day)return conflict('The rate must cover the measured equipment and its whole usage interval.');
    const hours=positiveAmount(d.hours),take=scaled(hours),all=scaled(u.usageHours),evidence=reference(d.evidence);
    const existing=(await related(env,internalCharge,u.equipmentId)).filter(e=>e.result.usageId===usage.recordId);
    const used=existing.reduce((sum,e)=>sum+scaled(e.result.hours),0n);
    if(used+take>all)return conflict('The requested hours exceed the unallocated measured usage.');
    const identity=proposalHash([usage.recordId,stockTextKey(evidence)]);await unused(env,internalCharge,identity);
    const unit=BigInt(r.hourlyCents),value=roundedRatio((used+take)*unit,1000n)-roundedRatio(used*unit,1000n);
    return {status:'allocated',data:{rate:pin(rate),usage:pin(usage),jobId:{id:job.id,revision:job.revision},hours,evidence},
      result:{identity,equipmentId:u.equipmentId,jobId:job.id,jobNumber:job.number,usageId:usage.recordId,hours,remainingHours:decimal(all-used-take),hourlyCents:r.hourlyCents,
        internalCents:String(value),externalCents:'0',effectiveDate:day,summary:hours+' equipment hours assigned to job '+job.number+'.'}};
  }
}];
