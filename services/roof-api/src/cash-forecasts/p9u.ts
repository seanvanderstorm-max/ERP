import {documentPin} from './p9a.js';
import {historicalEvent} from './forecast-baseline.js';
import {actualEvidence,bankEvidence,completedCashWeek,reconcileAmounts,superseding} from './weekly-actual.js';
import {proposalHash} from '../proposals/presentation.js';
import {bad,conflict,date,edition,field,plus,txDay,wording,type Rule,type V} from './model.js';

export const actions:Rule[]=[{
  phase:'P9U',action:'record_weekly_actual',title:'Record actual weekly cash',
  fields:[field('weekStart','Observed week starting Monday','date'),field('sourceKind','Actual cash evidence','select',['private_statement','accepted_bank_review']),
    field('statement','Weekly statement evidence','document',undefined,true),field('bankReview','Accepted bank review','bank-review',undefined,true),
    field('openingCents','Observed opening cash','cents',undefined,true),field('inflowCents','Observed receipts','cents',undefined,true),
    field('outflowCents','Observed payments','cents',undefined,true),field('closingCents','Observed closing cash','cents',undefined,true),
    field('supersedes','Prior observation to correct','cash-event',['approve_weekly_actual'],true),field('reason','Observation note','textarea')],
  retained:async(env,e)=>{await actualEvidence(env,e,false);},
  async execute(env,d){
    const weekStart=date(d.weekStart),weekEnd=plus(weekStart,6);
    if(!env.plan!.weeks.some((w:V)=>w.startOn===weekStart)||!completedCashWeek(weekEnd,txDay()))return bad('Choose a completed forecast week in Texas.');
    const accountReference=env.plan!.accountReference??env.history[0]!.data.accountReference;
    const supersedes=superseding(env,weekStart,d.supersedes),reason=wording(d.reason,1500,'an observation note');
    let amounts,statement=null,bankReview=null;
    if(d.sourceKind==='private_statement'){
      if(d.bankReview)return bad('Select one statement source.');
      statement=await documentPin(env,d.statement);amounts=reconcileAmounts(d);
    }else if(d.sourceKind==='accepted_bank_review'){
      if(d.statement||['openingCents','inflowCents','outflowCents','closingCents'].some(key=>d[key]!=null&&d[key]!==''))return bad('Bank review totals are derived from the accepted statement.');
      const checked=await bankEvidence(env,d.bankReview,true);
      if(checked.startsOn!==weekStart||checked.endsOn!==weekEnd||![checked.accountCode,checked.accountLabel].includes(accountReference))
        return conflict('The bank account and complete statement period must match this plan week.');
      bankReview=checked.source;amounts=checked.amounts;
    }else return bad('Select a private statement or an accepted bank review.');
    const evidence=statement??bankReview;
    if(env.history.some(e=>e.action==='record_weekly_actual'&&e.data.weekStart===weekStart&&
      proposalHash(e.data.statement??e.data.bankReview)===proposalHash(evidence)&&proposalHash(e.result.amounts)===proposalHash(amounts)))
      return conflict('This statement and its weekly cash totals were already recorded.');
    return {data:{weekStart,sourceKind:d.sourceKind,statement,bankReview,supersedes,reason},result:{weekStart,weekEnd,accountReference,amounts}};
  }
},{
  phase:'P9U',action:'approve_weekly_actual',title:'Approve actual weekly cash',review:true,
  fields:[field('observation','Submitted weekly observation','cash-event',['record_weekly_actual']),field('reason','Weekly cash review note','textarea')],
  async execute(env,d){
    const obs=historicalEvent(env,d.observation,['record_weekly_actual']);
    if(obs.actor===env.ctx.subject)return conflict('A different person must verify the original statement evidence.');
    if(env.history.some(e=>e.action==='approve_weekly_actual'&&e.data.observation.sha256===obs.sha256))return conflict('This observation is already approved.');
    superseding(env,obs.data.weekStart,obs.data.supersedes);
    await actualEvidence(env,obs,true);
    return {data:{observation:edition(obs),reason:wording(d.reason,1500,'a weekly review note')},result:{weekStart:obs.data.weekStart,
      weekEnd:obs.result.weekEnd,amounts:obs.result.amounts,source:obs.data.statement??obs.data.bankReview,approvedOn:txDay(),supersedes:obs.data.supersedes}};
  }
}];
