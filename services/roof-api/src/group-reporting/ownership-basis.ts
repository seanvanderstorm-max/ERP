import {code} from './accounts.js';
import {currentTrial} from './report-trial.js';
import {bad,conflict,edition,eventField,field,historical,id,note,noteField,uuidField,type Env,type Rule,type V} from './model.js';

export const ownershipAction='assess_group_ownership';
const choices=['no_book_investment','reviewed_book_value_elimination','unresolved_complex'];
function grossFor(row:V,entity:string):bigint{
  const entries:V[]=row.entries;
  return entries.filter(entry=>entry.layer==='source'&&entry.sourceEntityId===entity)
    .reduce((net:bigint,entry:V)=>net+BigInt(entry.debitCents)-BigInt(entry.creditCents),0n);
}
function supportedInvestment(env:Env,report:V,subsidiaryId:string,data:V){
  if(!data.adjustment||!data.investmentCode||!data.equityCode)return bad('Choose the reviewed adjustment and the two source-mapped reporting accounts.');
  const approval=historical(env,data.adjustment,'approve_adjustment');
  const proposed=historical(env,approval.data.adjustment,'propose_adjustment');
  if(proposed.actor===approval.actor)return conflict('The ownership adjustment requires an independent approval.');
  const investmentCode=code(data.investmentCode),equityCode=code(data.equityCode);
  const investment=report.rows.find((r:V)=>r.code===investmentCode&&r.classification==='asset');
  const equity=report.rows.find((r:V)=>r.code===equityCode&&r.classification==='equity');
  if(!investment||!equity)return conflict('Select the parent investment asset and the subsidiary equity account.');
  const value=grossFor(investment,env.ctx.entityId),localEquity=-grossFor(equity,subsidiaryId);
  const rows=proposed.data.rows as V[],asset=rows.find(r=>r.code===investmentCode),capital=rows.find(r=>r.code===equityCode);
  if(localEquity<=0n||localEquity>value||rows.length!==2||!asset||!capital||asset.debitCents!=='0'||capital.creditCents!=='0'||
     BigInt(asset.creditCents)!==localEquity||BigInt(capital.debitCents)!==localEquity)
    return conflict('The approved adjustment must eliminate equal source book values by crediting the investment and debiting the subsidiary equity.');
  if(!proposed.data.evidence?.sha256)return conflict('Select a reviewed ownership elimination with retained accounting support.');
  return {adjustment:edition(approval),proposal:edition(proposed),evidence:proposed.data.evidence,investmentCode,equityCode,bookValueCents:String(localEquity)};
}
export const assessOwnership:Rule={
  action:ownershipAction,phase:'P9AX',title:'Assess subsidiary ownership accounting',scope:'group',
  fields:[eventField('trial','Adjusted trial balance','build_adjusted_group_trial'),uuidField('subsidiaryId','Subsidiary entity ID'),
    field('treatment','Ownership treatment','select',choices),{...eventField('adjustment','Reviewed ownership adjustment','approve_adjustment'),optional:true},
    field('investmentCode','Parent investment group account','text',undefined,true),field('equityCode','Subsidiary equity group account','text',undefined,true),noteField],
  async execute(env,d){
    const {event,report}=await currentTrial(env,d.trial),subsidiaryId=id(d.subsidiaryId),treatment=d.treatment;
    if(!choices.includes(treatment))return bad('Choose an ownership accounting treatment.');
    if(subsidiaryId===env.ctx.entityId||!report.sourceEditions.some((s:V)=>s.fromEntityId===subsidiaryId))
      return conflict('Choose a directly owned subsidiary that contributed to this reporting period.');
    let support:V={};
    if(treatment==='reviewed_book_value_elimination')support=supportedInvestment(env,report,subsidiaryId,d);
    else if(d.adjustment||d.investmentCode||d.equityCode)return bad('Select ownership accounts and an adjustment only for a book-value elimination.');
    return {data:{trial:edition(event),subsidiaryId,treatment,reason:note(d.reason),...support},
      result:{trialSha256:report.reportSha256,subsidiaryId,treatment,...support}};
  }
};
export function ownershipFor(env:Env,trial:V,data:V,current:boolean){
  const sourceIds:string[]=[...new Set<string>(trial.sourceEditions.map((s:V)=>String(s.fromEntityId)))].filter(id=>id!==env.ctx.entityId).sort();
  const archived:V[]=data.ownershipAssessments??[],ownership:V[]=[];
  if(!current&&archived.length!==sourceIds.length)return conflict('The prepared close is missing its subsidiary ownership assessments.');
  const claimed=new Set<string>(),allocated=new Map<string,bigint>();
  for(const [index,entityId] of sourceIds.entries()){
    const assessment=current?env.history.findLast(e=>e.action===ownershipAction&&e.data.subsidiaryId===entityId):
      historical(env,archived[index]!,ownershipAction);
    if(!assessment||assessment.result.subsidiaryId!==entityId||assessment.result.trialSha256!==trial.reportSha256)
      return conflict('Assess ownership for every subsidiary against the selected reporting balances.');
    if(current&&archived.length&&archived[index]?.sha256!==assessment.sha256)
      return conflict('A subsidiary ownership assessment changed. Prepare the group close again.');
    if(assessment.data.treatment==='unresolved_complex')return conflict('Resolve acquisition, ownership, currency or other complex items before closing this group.');
    const resolution:V={entityId,assessment:edition(assessment),treatment:assessment.data.treatment,reason:assessment.data.reason,actor:assessment.actor};
    if(assessment.data.treatment==='reviewed_book_value_elimination'){
      const support=supportedInvestment(env,trial,entityId,assessment.data);
      if(claimed.has(support.adjustment.sha256))return conflict('A single ownership adjustment cannot clear two subsidiaries.');
      claimed.add(support.adjustment.sha256);
      allocated.set(support.investmentCode,(allocated.get(support.investmentCode)??0n)+BigInt(support.bookValueCents));
      Object.assign(resolution,support);
    }
    ownership.push(resolution);
  }
  for(const [investmentCode,amount] of allocated){
    const investment=trial.rows.find((row:V)=>row.code===investmentCode);
    if(grossFor(investment,env.ctx.entityId)!==amount)return conflict('Allocate the entire parent investment account across its subsidiary book-value eliminations before closing.');
  }
  return ownership;
}
