import {addReportEntry,finalizeBasis,grossBasis} from './aggregate.js';import {resolvePair} from './elimination.js';import {currentAssertions} from './intercompany.js';
import {pairIssues} from './matching.js';import {mismatches} from './p9an.js';import {settlementState} from './settlements.js';
import {edition,historical,type Env,type V} from './model.js';
import {withdrawnExposures} from './withdrawn-exposures.js';
export async function reportBasis(env:Env):Promise<V>{
 const gross=grossBasis(env),issues:V[]=[...gross.issues,...mismatches(env).map(row=>({code:'reciprocal_exception',detail:row.reference+' · '+row.issues.join(', '),...row}))];
 issues.push(...withdrawnExposures(env,gross.sourceEditions));
 if(!env.book.completeness?.ready||env.book.completeness.coverageSha256!==gross.coverageSha256)issues.push({code:'coverage_review_required',detail:'Review current source coverage.'});
 if(env.book.grossTrialBalance?.coverageSha256!==gross.coverageSha256)issues.push({code:'gross_report_required',detail:'Prepare the current aggregate trial balance.'});
 const matches=env.history.filter(e=>e.action==='match_reciprocal'),current=currentAssertions(env),used=new Map<string,{cap:bigint,total:bigint}>();
 const eliminations:V[]=[],adjustments:V[]=[],settlements:V[]=[];
 for(const m of matches){const {seller,buyer}=resolvePair(env,m);
   if(!current.some(a=>a.sha256===seller.sha256)||!current.some(a=>a.sha256===buyer.sha256))continue;
   if(pairIssues(env,seller,buyer).length){issues.push({code:'invalid_match',detail:m.result.reference});continue;}
   const settlement=settlementState(env,seller,buyer,gross.sourceEditions);issues.push(...settlement.issues);
   if(settlement.matched.length)settlements.push({match:edition(m),reference:m.result.reference,...settlement});
   for(const src of [seller,buyer]){
     const s=src.payload,p=gross.sourceEditions.find(x=>x.fromEntityId===src.fromEntityId);
     for(const [code,normal,amount] of [[s.positionCode,s.side==='seller'?'debitCents':'creditCents',settlement.remainingCents],[s.activityCode,s.side==='seller'?'creditCents':'debitCents',s.amountCents]]){
       const row=p?.rows.find((r:V)=>r.code===code),key=[src.fromEntityId,code,normal].join('|'),total=used.get(key)?.total??0n;
       used.set(key,{cap:BigInt(row?.[normal]??'0'),total:total+BigInt(amount)});}
   }
   for(const kind of ['balance','activity']){const posting=env.history.find(e=>e.result.elimination?.kind===kind&&e.data.match?.sha256===m.sha256);
     if(!posting){issues.push({code:'missing_'+kind+'_elimination',detail:m.result.reference});continue;}
     const amount=kind==='balance'?settlement.remainingCents:m.result.amountCents;
     const legs:V[]=[];for(const old of posting.result.elimination.legs){
       const mapping=env.book.mappings.find((r:V)=>r.entityId===old.sourceEntityId&&r.localCode===old.localCode);
       if(!mapping||mapping.groupCode!==old.groupCode){issues.push({code:'changed_elimination_mapping',detail:old.localCode+' changed group account after elimination.'});continue;}
       const acct=gross.accounts.find(a=>a.code===old.groupCode);if(!acct)continue;
       const entry={layer:'elimination',kind,groupCode:old.groupCode,localCode:old.localCode,sourceEntityId:old.sourceEntityId,sourceEvent:edition(posting),match:edition(m),declaration:old.declaration,reference:m.result.reference,debitCents:old.debitCents==='0'?'0':amount,creditCents:old.creditCents==='0'?'0':amount};
       addReportEntry(acct,entry);legs.push(entry);}
     eliminations.push({kind,reference:m.result.reference,sourceEvent:edition(posting),match:edition(m),amountCents:amount,legs});}
 }
 for(const [key,{cap,total}] of used)if(total>cap)issues.push({code:'source_capacity',detail:key+' has less certified balance than the attributed eliminations.'});
 for(const p of env.history.filter(e=>e.action==='propose_adjustment')){
  if(env.history.some(e=>e.action==='reject_adjustment'&&e.data.adjustment.sha256===p.sha256))continue;
  const accepted=env.history.find(e=>e.action==='approve_adjustment'&&e.data.adjustment.sha256===p.sha256);
  if(!accepted){issues.push({code:'pending_adjustment',detail:p.data.label+' is pending review.'});continue;}
  for(const row of p.data.rows){const account=gross.accounts.find(a=>a.code===row.code);if(!account){issues.push({code:'missing_adjustment_account',detail:row.code});continue;}
    addReportEntry(account,{layer:'adjustment',sourceEntityId:env.ctx.entityId,sourceEvent:edition(accepted),proposal:edition(p),evidence:p.data.evidence,reference:p.data.label,debitCents:row.debitCents,creditCents:row.creditCents});}
  adjustments.push({label:p.data.label,proposal:edition(p),approval:edition(accepted),evidence:p.data.evidence,rows:p.data.rows});}
 return finalizeBasis({...gross,issues,eliminations,adjustments,settlements,calendar:env.book.calendar??null});}
