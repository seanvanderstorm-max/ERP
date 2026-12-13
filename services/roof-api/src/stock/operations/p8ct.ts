import {proposalHash} from '../../proposals/presentation.js';
import {agreementTerm,agreementVersions,termCovers} from '../../roof-sections/agreement-scope.js';
import {conflict} from '../count-journal.js';
import {date,field,history,operation,pin,reference,table,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {cents,equalMonthSchedule} from './stock-value-math.js';
import {moneyReview} from './stock-value-position.js';
import {monthEnd,monthsCovered} from './p8cq.js';
import {agreementAccess,customerFunding,roofSource} from './agreement-sources.js';
export const coverage='record_funded_service_coverage',earned='recognize_delivered_coverage';
export const actions:Definition[]=[
  {phase:'P8CT',action:coverage,title:'Fund an authorized service agreement',review:true,access:agreementAccess,actionGrants:moneyReview,
    fields:[field('agreement','Authorized maintenance agreement','section_agreement'),field('funding','Customer receipt allocation','cash_allocation'),
      field('amountCents','Prepaid coverage (USD)','money'),{...field('policy','Earning policy','select'),choices:['equal_months_with_completed_visit']},field('evidence','Controller policy and customer terms','textarea')],
    async execute(env,d){
      const roof=await roofSource(env,d.agreement,agreementVersions),f=await customerFunding(env,d.funding),amount=cents(d.amountCents);
      const {terms}=agreementTerm(roof.history,roof.event),from=String(terms.values.startsOn),through=String(terms.values.endsOn),months=monthsCovered(from,through);
      if(d.policy!=='equal_months_with_completed_visit'||f.job.customer_id!==roof.section.customer_id||f.job.property_id!==roof.section.property_id||
        f.date>through||!termCovers(roof.history,roof.event,from))return conflict('Choose a receipt allocation for the covered property and an authorized calendar-month agreement.');
      const fundingKey=proposalHash([f.pin.id,f.pin.invoiceId]),identity=proposalHash([roof.section.id,roof.event.id]);
      await unused(env,coverage,identity);
      const entries=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND (event#>>'{result,fundingKey}'=$3 OR (event#>>'{result,sectionId}'=$4 AND event#>>'{result,agreementId}'=$5))",
        [env.branchId,coverage,fundingKey,roof.section.id,roof.event.values.agreement]);
      let used=0n;
      for(const row of entries.rows){
        const previous=(await history(env.c,env.branchId,row.record_id,1))[0]!.event.result;
        if(previous.sectionId===roof.section.id&&previous.agreementId===roof.event.values.agreement&&previous.from<=through&&previous.through>=from)
          return conflict('Part of this agreement term already has funded coverage. Select a separate renewal term.');
        if(previous.fundingKey===fundingKey)used+=BigInt(previous.prepaidCents);
      }
      if(amount<=0n||amount+used>f.amount)return conflict('The requested agreement funding exceeds the remaining customer allocation.');
      return {status:'funded',data:{agreement:roof.pin,funding:f.pin,amountCents:String(amount),policy:d.policy,evidence:reference(d.evidence)},result:{
        identity,fundingKey,jobId:f.job.id,sectionId:roof.section.id,agreementId:roof.event.values.agreement,agreementVersionId:roof.event.id,from,through,months,currency:'USD',effectiveDate:f.date,
        prepaidCents:String(amount),unearnedCents:String(amount),unassignedFundingCents:String(f.amount-used-amount),receipt:f.receipt,
        summary:'Linked an accepted customer receipt allocation to the signed service agreement and its coverage dates.'}};
    }},
  {phase:'P8CT',action:earned,title:'Recognize delivered agreement coverage',review:true,access:agreementAccess,actionGrants:moneyReview,
    fields:[operation('coverage','Funded service agreement',coverage,'funded'),field('delivery','Completed covered visit','section_visit'),field('cutoff','Earned through date','date'),field('review','Delivery review','textarea')],
    async execute(env,d){
      const c=await pinnedOperation(env,d.coverage,coverage,'funded'),s=c.result,delivery=await roofSource(env,d.delivery,['visit_done']),day=date(d.cutoff);
      const f=await customerFunding(env,c.data.funding),roof=await roofSource(env,c.data.agreement,agreementVersions);
      if(f.pin.sha256!==c.data.funding.sha256||delivery.section.id!==s.sectionId||delivery.event.values.result!=='Completed as scoped')return conflict('The coverage requires a completed visit on the funded roof.');
      const rows=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{data,coverage,recordId}'=$3 ORDER BY entry_sequence",[env.branchId,earned,c.recordId]);
      const index=rows.rowCount??0,period=monthEnd(s.from,index),completed=String(delivery.event.values.completedOn);
      const booking=delivery.history.find(e=>e.id===delivery.event.values.visit),start=period.slice(0,7)+'-01';
      if(index>=s.months||day<period||day<s.effectiveDate||completed<start||completed>period||booking?.values.version!==s.agreementVersionId||
        !termCovers(roof.history,roof.event,start)||!termCovers(roof.history,roof.event,period))return conflict('Use the next fully covered month and a completed visit in that month under this agreement version.');
      let total=0n;for(const row of rows.rows){const prior=(await history(env.c,env.branchId,row.record_id,1))[0]!.event;
        if(prior.result.cutoff>day)return conflict('The earning cutoff cannot precede a previously recognized month.');total+=BigInt(prior.result.earnedCents);}
      const identity=proposalHash([c.recordId,delivery.event.id]);await unused(env,earned,identity);
      const amount=equalMonthSchedule(BigInt(s.prepaidCents),s.months)[index]!;
      return {status:'earned',data:{coverage:pin(c),delivery:delivery.pin,cutoff:day,review:reference(d.review)},result:{identity,jobId:s.jobId,sectionId:s.sectionId,cutoff:day,periodEnd:period,
        currency:'USD',earnedCents:String(amount),cumulativeEarnedCents:String(total+amount),unearnedCents:String(BigInt(s.prepaidCents)-total-amount),
        summary:'Recognized one covered month using its completed maintenance visit.'}};
    }}];
