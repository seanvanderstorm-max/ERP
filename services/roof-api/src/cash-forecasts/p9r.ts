import {bad,conflict,date,field,type Rule} from './model.js';
import {amount,linePin,newLine,replaceLine,selectedLine,why} from './lines.js';
import {cashLine} from './sources.js';
import {docGrants,privateEvidence,retainedDocument} from './planning.js';
export const actions:Rule[]=[{phase:'P9R',action:'hold_mortgage_receipt',title:'Hold a receipt for mortgage endorsement',
 fields:[cashLine('line','Planned invoice receipt',['invoice']),field('heldCents','Conditional amount','cents'),field('releaseDate','Earliest assumed release','date'),field('reason','Endorsement condition','textarea')],
 async execute(env,d){const l=selectedLine(env.plan,d.line,l=>l.sourceKind==='invoice'&&!l.hold),held=amount(d.heldCents),releaseDate=date(d.releaseDate),remainder=BigInt(l.amountCents)-BigInt(held);
  if(remainder<0n||releaseDate<l.date)return conflict('The hold must fit in the expected receipt and its assumed release must follow the original date.');
  const changes=[newLine({...replaceLine(l,{}),parentLineId:l.id,category:'mortgage_hold',date:releaseDate,confidence:'scenario',amountCents:held,hold:{originalDate:l.date,confidence:l.confidence,priorCategory:l.category,state:'conditional'}})];
  if(remainder)changes.push(replaceLine(l,{amountCents:String(remainder)}));
  return {data:{line:linePin(l),heldCents:held,releaseDate,reason:why(d.reason)},result:{changes,removeIds:remainder?[]:[l.id],conditionalCents:held}};}
},{phase:'P9R',action:'release_mortgage_receipt',title:'Plan an evidenced endorsement release',retained:retainedDocument,readGrants:docGrants,
 fields:[{...cashLine('line','Conditional mortgage receipt',['invoice']),categories:['mortgage_hold']},field('date','Supported release date','date'),field('evidence','Endorsement evidence','document'),field('reason','Release basis','textarea')],
 async execute(env,d){const l=selectedLine(env.plan,d.line,l=>l.hold?.state==='conditional'),day=date(d.date),evidence=await privateEvidence(env,d.evidence);
  if(evidence.jobId!==l.source.jobId||day<l.hold.originalDate)return conflict('Choose matching endorsement evidence and a supported release date.');
  return {data:{line:linePin(l),date:day,evidence,reason:why(d.reason)},result:{changes:[replaceLine(l,{date:day,category:l.hold.priorCategory,confidence:l.hold.confidence==='scenario'?'expected':l.hold.confidence,hold:{...l.hold,state:'released',evidence}})],releasedCents:l.amountCents}};}}];
