import {bad,conflict,date,field,type Rule,type V} from './model.js';
import {amount,choice,linePin,selectedLine,why} from './lines.js';
import {cashLine} from './sources.js';
import {businessKey,cashOut,docGrants,ref,uniqueFact,privateEvidence,retainedDocument} from './planning.js';
const kinds=['employee_withholding','employer_tax'];
export const actions:Rule[]=[{phase:'P9J',action:'schedule_payroll_remittance',title:'Schedule a payroll remittance',
 fields:[cashLine('payroll','Payroll run',['payroll']),field('kind','Remittance component','select',kinds),field('date','Remittance date','date'),
 field('amountCents','Remittance amount','cents'),field('reason','Remittance basis','textarea')],async execute(env,d){
  const p=selectedLine(env.plan,d.payroll,l=>l.sourceKind==='payroll'),kind=choice(d.kind,kinds),day=date(d.date),sum=amount(d.amountCents);
  if(day<p.date)return bad('Select a remittance date on or after payday.');
  const cap=BigInt(kind==='employee_withholding'?p.source.withholdingCents:p.source.employerTaxCents);
  const used=env.plan!.lines.filter((l:V)=>l.sourceKind==='payroll_remittance'&&l.source.payrollId===p.id&&l.source.kind===kind).reduce((n:bigint,l:V)=>n+BigInt(l.amountCents),0n);
  if(used+BigInt(sum)>cap)return conflict('The remittance exceeds the remaining supported payroll component.');
  return {data:{payroll:linePin(p),kind,date:day,amountCents:sum,reason:why(d.reason)},result:{changes:[cashOut('payroll_remittance',p.label+' '+kind,day,sum,{payrollId:p.id,kind})],remainingCents:String(cap-used-BigInt(sum))}};}
},{phase:'P9J',action:'schedule_tax_remittance',title:'Schedule a separate business tax remittance',readGrants:docGrants,retained:retainedDocument,
 fields:[field('reference','Non-payroll tax reference','text'),field('date','Due date','date'),field('amountCents','Remittance amount','cents'),field('evidence','Tax remittance evidence','document'),field('reason','Remittance basis','textarea')],
 async execute(env,d){const reference=ref(d.reference),day=date(d.date),sum=amount(d.amountCents),key=businessKey('business_tax',reference);uniqueFact(env,key);
 const evidence=await privateEvidence(env,d.evidence);return {data:{reference,date:day,amountCents:sum,evidence,reason:why(d.reason)},result:{changes:[cashOut('business_tax',reference,day,sum,{businessKey:key,evidence})]}};}}];
