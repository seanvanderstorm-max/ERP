import {bad,cents,date,field,type Rule} from './model.js';
import {why} from './lines.js';
import {businessKey,cashOut,docGrants,ref,uniqueFact,privateEvidence,retainedDocument} from './planning.js';
export const actions:Rule[]=[{phase:'P9L',action:'plan_debt_service',title:'Plan debt principal and interest',readGrants:docGrants,retained:retainedDocument,
 fields:[field('reference','Loan reference','text'),field('installment','Installment reference','text'),field('date','Payment due date','date'),field('principalCents','Principal due','cents'),field('interestCents','Interest due','cents'),field('evidence','Debt schedule evidence','document'),field('reason','Debt service basis','textarea')],
 async execute(env,d){const reference=ref(d.reference),installment=ref(d.installment),key=businessKey('debt',reference,installment);uniqueFact(env,key);
 const day=date(d.date),principalCents=cents(d.principalCents),interestCents=cents(d.interestCents);if(principalCents==='0'&&interestCents==='0')return bad('Enter principal or interest for this payment.');
 const evidence=await privateEvidence(env,d.evidence),source={businessKey:key,reference,installment,evidence},changes=[];
 if(principalCents!=='0')changes.push(cashOut('debt_principal',reference+' principal',day,principalCents,source));if(interestCents!=='0')changes.push(cashOut('debt_interest',reference+' interest',day,interestCents,source));
 return {data:{reference,installment,date:day,principalCents,interestCents,evidence,reason:why(d.reason)},result:{changes,totalCents:String(BigInt(principalCents)+BigInt(interestCents))}};}}];
