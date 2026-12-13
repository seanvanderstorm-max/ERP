import {date,field,type Rule} from './model.js';
import {amount,why} from './lines.js';
import {businessKey,cashOut,docGrants,ref,uniqueFact,privateEvidence,retainedDocument} from './planning.js';
export const actions:Rule[]=[{phase:'P9K',action:'plan_capital_installment',title:'Plan a capital-spending installment',readGrants:docGrants,retained:retainedDocument,
 fields:[field('reference','Acquisition reference','text'),field('assetName','Equipment or asset','text'),field('installment','Installment reference','text'),field('date','Installment due date','date'),field('amountCents','Installment amount','cents'),field('evidence','Acquisition evidence','document'),field('reason','Acquisition assumption','textarea')],
 async execute(env,d){const reference=ref(d.reference),assetName=ref(d.assetName),installment=ref(d.installment),key=businessKey('capital',reference,installment);uniqueFact(env,key);
 const day=date(d.date),sum=amount(d.amountCents),evidence=await privateEvidence(env,d.evidence);
 return {data:{reference,assetName,installment,date:day,amountCents:sum,evidence,reason:why(d.reason)},result:{changes:[cashOut('capital',assetName+' · '+installment,day,sum,{businessKey:key,reference,installment,evidence})]}};}}];
