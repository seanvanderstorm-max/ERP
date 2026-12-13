import {documentPin} from './p9a.js';
import {field,conflict,date,type Rule,type V} from './model.js';
import {amount,newLine,why} from './lines.js';
import {authorities,milestoneGrants} from './milestones.js';
import {sourceField,chooseSource,retainSource} from './sources.js';
import {authorizeJob} from '../documents/service.js';
import {verifyPrivateEvidence} from '../claims/amendment-base.js';
export const actions:Rule[]=[{phase:'P9F',action:'plan_funded_milestone',title:'Plan a funded contract milestone',sources:authorities,readGrants:milestoneGrants,
 fields:[sourceField('authority','Approved milestone authority','milestone'),{key:'milestoneKey',label:'Funded milestone',type:'source_choice',sourceField:'authority',optionsKey:'milestones'},
   field('date','Expected funding date','date'),field('amountCents','Supported funding amount','cents'),field('fundingEvidence','Funding evidence','document'),field('reason','Funding basis','textarea')],
 async retained(env,e){const p=e.data.fundingEvidence;await authorizeJob(env.c,env.ctx,p.jobId,'documents:read');await verifyPrivateEvidence(env.c,p.jobId,{...p,kind:'job_document'},false);},
 async execute(env,d){const a=await chooseSource(env,authorities,d.authority),m=a.milestones.find((m:V)=>m.key===d.milestoneKey),sum=amount(d.amountCents);
  if(!m||BigInt(sum)>BigInt(m.availableCents)||env.plan!.lines.some((l:V)=>l.sourceKind==='milestone'&&l.source.id===a.id&&l.source.milestoneKey===m.key))
    return conflict('Choose an unrepresented funded milestone within its unbilled approved amount.');
  const proof=await documentPin(env,d.fundingEvidence);if(proof.jobId!==a.jobId)return conflict('Funding evidence must belong to this contract job.');
  const day=date(d.date),data={authority:a.pin,milestoneKey:m.key,date:day,amountCents:sum,fundingEvidence:proof,reason:why(d.reason)};
  return {data,result:{changes:[newLine({sourceKind:'milestone',source:{...a.pin,milestoneKey:m.key,evidence:proof},category:'contract_milestone',label:m.label,date:day,direction:'inflow',confidence:'expected',amountCents:sum})],sourceEvidence:a}};}}];
