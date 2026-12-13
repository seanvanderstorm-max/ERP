import type {V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {assessedTicket,checkOriginalRoofs,edition,samePins,stockReconciliation,prepaidReconciliation} from './cross-close-sources.js';
import {pin,type Env} from './journal.js';
import {rentalCharge,expenseCharge} from './p8cd.js';
import {internalCharge} from './p8cf.js';
import {recovery} from './p8cg.js';
import {handoff} from './p8ch.js';
import {profitability} from './p8cu.js';

export async function calculateClose(env:Env,basis:V){
  const {cutoff,currency,scopeBranchId}=basis;
  if(basis.version!==1||scopeBranchId!==env.branchId||currency!=='USD')return conflict('The reconciliation evidence scope is invalid.');
  const differences:V[]=[];
  const stock=await edition(env,basis.stock,stockReconciliation),prepaid=await edition(env,basis.prepaid,prepaidReconciliation);
  for(const e of [stock,prepaid])if(e.status!=='reconciled'||e.result.cutoff!==cutoff||e.result.currency!==currency||e.result.scopeBranchId!==scopeBranchId)
    return conflict('A control does not share this branch, currency and cutoff.');
  const s=stock.result,p=prepaid.result,sc=await edition(env,stock.data.control,'observe_stock_gl_control'),pc=await edition(env,prepaid.data.control,'observe_prepaid_control');
  if(s.controlCents!==sc.result.controlCents||p.controlCents!==pc.result.controlCents)return conflict('A control observation differs from its retained reconciliation.');
  const stockSum=s.rows.reduce((n:bigint,r:V)=>n+BigInt(r.valueCents),0n),prepaidSum=p.rows.reduce((n:bigint,r:V)=>n+BigInt(r.balanceCents),0n);
  const stockDiff=BigInt(sc.result.controlCents)-stockSum,prepaidDiff=BigInt(pc.result.controlCents)-prepaidSum;
  if(String(stockSum)!==s.stockValueCents||String(prepaidSum)!==p.scheduleCents||String(stockDiff)!==s.differenceCents||String(prepaidDiff)!==p.differenceCents)
    return conflict('The source lines do not reproduce the retained reconciliation totals.');
  for(const row of s.rows)if(row.lastSource)await edition(env,row.lastSource);
  for(const row of p.rows){await edition(env,row.schedule);for(const m of row.movements)await edition(env,m);}
  let explained=0n;
  for(const ptr of basis.explanations){const x=await edition(env,ptr,'explain_stock_control_difference');if(x.data.report.sha256!==stock.sha256)return conflict('A stock explanation belongs to a different report.');explained+=BigInt(x.result.amountCents);}
  if(stockDiff)differences.push({kind:'stock_control',detail:'Stock carrying value differs from the external control.',differenceCents:String(stockDiff),unexplainedCents:String(stockDiff-explained),source:pin(stock)});
  if(s.unvaluedPositions)differences.push({kind:'stock_quantity',detail:'Counted and valued inventory quantities differ.',positions:s.unvaluedPositions,source:pin(stock)});
  if(prepaidDiff)differences.push({kind:'prepaid_control',detail:'Prepaid schedules differ from the external control.',differenceCents:String(prepaidDiff),review:prepaid.data.review,source:pin(prepaid)});
  const equipment=new Map<string,V>(),delivered=new Set<string>(),paired=new Set<string>();let external=0n,internal=0n,offset=0n;
  for(const ptr of basis.equipment){
    const e=await edition(env,ptr),r=e.result;
    if(r.effectiveDate>cutoff)return conflict('The equipment line falls after the packet cutoff.');
    equipment.set(e.recordId,e);
    if(e.operation===rentalCharge||e.operation===expenseCharge)external+=BigInt(r.externalCents);
    else if(e.operation===internalCharge)internal+=BigInt(r.internalCents);
    else if(e.operation===recovery){offset+=BigInt(r.internalRecoveryCents);paired.add(e.data.charge.recordId);}
    else return conflict('The equipment cost source is invalid.');
  }
  for(const ptr of basis.handoffs){
    const e=await edition(env,ptr,handoff);if(e.status!=='delivered'||e.result.cutoff>cutoff)return conflict('The handoff does not belong to this cutoff.');
    for(const l of e.result.lines){
      if(equipment.get(l.source.recordId)?.sha256!==l.source.sha256||delivered.has(l.source.recordId))return conflict('A delivered equipment line is missing or duplicated.');
      delivered.add(l.source.recordId);
    }
  }
  const equipmentRows:V[]=[];let undelivered=0n;
  for(const e of equipment.values()){
    if(e.operation===recovery){
      if(equipment.get(e.data.charge.recordId)?.sha256!==e.data.charge.sha256||BigInt(e.result.internalRecoveryCents)!==-BigInt(equipment.get(e.data.charge.recordId)!.result.internalCents))
        return conflict('The paired company recovery does not reproduce the originating charge.');
      continue;
    }
    const amount=BigInt(e.result.externalCents)+BigInt(e.result.internalCents),sent=delivered.has(e.recordId);
    equipmentRows.push({source:pin(e),jobId:e.result.jobId,amountCents:String(amount),delivered:sent,paired:e.operation===internalCharge?paired.has(e.recordId):null});
    if(!sent)undelivered+=amount;
  }
  if(internal+offset!==0n||equipmentRows.some(r=>r.paired===false))differences.push({kind:'unpaired_equipment',detail:'An internal equipment charge awaits paired company recovery.',amountCents:String(internal+offset)});
  if(equipmentRows.some(r=>!r.delivered))differences.push({kind:'equipment_handoff',detail:'Equipment costs await reviewed delivery to job control.',amountCents:String(undelivered)});
  const tickets:V[]=[];let actual=0n,revenue=0n,callbacks=0n,reviewed=0,stale=0;
  for(const t of basis.service){
    if(await assessedTicket(env,t,cutoff)!==t.positionSha256)return conflict('A retained service position failed reproduction.');
    await checkOriginalRoofs(env,t,cutoff);
    for(const a of t.attributions)await edition(env,a);
    if(!t.report){tickets.push({jobId:t.jobId,ticketId:t.ticketId,status:'missing_review',source:null});continue;}
    const report=await edition(env,t.report,profitability),r=report.result;
    if(r.scopeBranchId!==scopeBranchId||r.jobId!==t.jobId||r.ticketId!==t.ticketId||r.currency!==currency||r.cutoff!==cutoff||report.status!=='reviewed')
      return conflict('The service report is outside the retained scope.');
    if(BigInt(r.actualCents)!==BigInt(r.countedServiceCents)+BigInt(r.inventoryCents)+BigInt(r.equipmentCents)||BigInt(r.marginCents)!==BigInt(r.observedRevenueCents)-BigInt(r.actualCents))
      return conflict('The service cost and revenue components do not reproduce its margin.');
    const matches=r.nativePosition===t.positionSha256&&proposalHash(r.roofSections)===proposalHash(t.roofSources)&&samePins(r.rows.filter((l:V)=>l.attribution).map((l:V)=>l.attribution),t.attributions);
    reviewed++;if(!matches)stale++;
    actual+=BigInt(r.actualCents);revenue+=BigInt(r.observedRevenueCents);callbacks+=BigInt(r.callbackCostCents??'0');
    tickets.push({jobId:t.jobId,ticketId:t.ticketId,status:matches?'reviewed':'stale_review',source:pin(report),actualCents:r.actualCents,observedRevenueCents:r.observedRevenueCents,marginCents:r.marginCents});
  }
  const missing=tickets.length-reviewed;
  if(stale||missing)differences.push({kind:'service_coverage',detail:'Some tickets need a current profitability review for this cutoff.',missingTickets:missing,staleTickets:stale});
  const sections={stock:{source:pin(stock),observation:pin(sc),stockValueCents:String(stockSum),controlCents:s.controlCents,differenceCents:String(stockDiff),explainedCents:String(explained),unexplainedCents:String(stockDiff-explained),unvaluedPositions:s.unvaluedPositions},
    prepaid:{source:pin(prepaid),observation:pin(pc),scheduleCents:String(prepaidSum),controlCents:p.controlCents,differenceCents:String(prepaidDiff)},
    equipment:{externalCents:String(external),internalChargesCents:String(internal),internalRecoveryCents:String(offset),companyNetCents:String(external+internal+offset),undeliveredCents:String(undelivered),rows:equipmentRows,handoffs:basis.handoffs},
    service:{nativeTickets:tickets.length,reviewedTickets:reviewed,missingTickets:missing,staleTickets:stale,actualCents:String(actual),observedRevenueCents:String(revenue),marginCents:String(revenue-actual),callbackCostCents:String(callbacks),tickets}};
  const disposition=differences.length?'needs_review':'matched';
  return {cutoff,currency,scopeBranchId,sections,differences,disposition,packetSha256:proposalHash({basis,sections,differences,disposition})};
}
