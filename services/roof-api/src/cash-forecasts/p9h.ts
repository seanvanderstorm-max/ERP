import {date,field,type Rule} from './model.js';
import {bands,choice,newLine,primary} from './lines.js';
import {chooseSource,retainSource,sourceField} from './sources.js';
import {purchases,purchaseGrants} from './commitments.js';
export const actions:Rule[]=[{phase:'P9H',action:'plan_purchase_commitment',title:'Plan an unbilled purchase commitment',readGrants:purchaseGrants,sources:purchases,retained:retainSource('purchase'),
 fields:[sourceField('purchase','Unbilled purchase commitment','purchase'),field('date','Expected supplier payment','date'),field('confidence','Confidence','select',bands)],async execute(env,d){
  const p=await chooseSource(env,purchases,d.purchase);primary(env.plan!,'purchase',p.id);const data={purchase:p.pin,date:date(d.date),confidence:choice(d.confidence,bands)};
  return {data,result:{changes:[newLine({category:'purchase_commitment',direction:'outflow',label:p.label,date:data.date,amountCents:p.amountCents,confidence:data.confidence,sourceKind:'purchase',source:p.pin})],sourceEvidence:p}};}}];
