import {bad,cents,date,field,type Rule} from './model.js';
import {amount,why} from './lines.js';
import {businessKey,cashOut,docGrants,ref,uniqueFact,privateEvidence,retainedDocument} from './planning.js';
export const actions:Rule[]=[{phase:'P9I',action:'schedule_payroll',title:'Schedule a payroll run',readGrants:docGrants,retained:retainedDocument,
 fields:[field('reference','Payroll run reference','text'),field('periodStart','Pay period start','date'),field('periodEnd','Pay period end','date'),field('payDate','Pay date','date'),
 field('netPayCents','Take-home pay','cents'),field('withholdingCents','Employee withholding','cents'),field('employerTaxCents','Employer payroll taxes','cents'),
 field('evidence','Payroll evidence','document'),field('reason','Payroll basis','textarea')],async execute(env,d){
  const reference=ref(d.reference),periodStart=date(d.periodStart),periodEnd=date(d.periodEnd),payDate=date(d.payDate);
  if(periodStart>periodEnd||periodEnd>payDate)return bad('End the pay period before or on the pay date.');
  const key=businessKey('payroll',reference);uniqueFact(env,key);const evidence=await privateEvidence(env,d.evidence),netPayCents=amount(d.netPayCents),withholdingCents=cents(d.withholdingCents),employerTaxCents=cents(d.employerTaxCents);
  const data={reference,periodStart,periodEnd,payDate,netPayCents,withholdingCents,employerTaxCents,evidence,reason:why(d.reason)};
  return {data,result:{changes:[cashOut('payroll',reference,payDate,netPayCents,{businessKey:key,withholdingCents,employerTaxCents,periodStart,periodEnd,evidence})]}};}}];
