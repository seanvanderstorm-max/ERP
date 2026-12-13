import {createHash} from 'node:crypto';
import {proposalHash} from '../proposals/presentation.js';
import {corrupt,edition,requireEvent,type Env,type V} from './model.js';

export function approvedStatement(env:Env,approval:V){
  const event=requireEvent(env,approval,'approve_comparative_packet'),report=event.result.report;
  if(proposalHash(report)!==event.result.packetSha256)return corrupt();
  return {event,report,packetSha256:event.result.packetSha256 as string};
}
export function textCell(input:unknown){
  let value=String(input);
  if(/^[\u0000-\u0020]*[=+@-]/.test(value)||/^[\r\n\t]/.test(value))value="'"+value;
  return '"'+value.replaceAll('"','""')+'"';
}
export const byteHash=(bytes:string)=>createHash('sha256').update(bytes,'utf8').digest('hex');
export function comparativeCSV(env:Env,approval:V){
  const {event,report,packetSha256}=approvedStatement(env,approval),basis=report.basis;
  const lines=['section,account,label,prior_cents,current_cents,change_cents,notes,source_sha256'];
  const row=(kind:string,code:string,label:string,prior:string,current:string,change:string,notes:string,source=packetSha256)=>{
    lines.push([kind,textCell(code),textCell(label),prior,current,change,textCell(notes),source].join(','));
  };
  for(const category of ['income','balance'])for(const r of report[category].rows)
    row(category,r.code,r.label,r.priorCents,r.currentCents,r.changeCents,r.classification,basis.basisSha256);
  const cash=report.cash;
  for(const name of ['operating','investing','financing'])row('cash_flow','',name,'',cash[name].netFlowCents,'','');
  row('cash_total','','Opening to closing cash',cash.openingCashCents,cash.reportedClosingCents,cash.netChangeCents,'');
  for(const pair of cash.noncash.pairs)row('noncash',pair.fromCode,pair.toCode,'',pair.amountCents,'',pair.reason);
  const eq=report.equity;
  row('equity_total','','Opening to closing equity',eq.opening.openingEquityCents,eq.reportedEquityCents,
    String(BigInt(eq.reportedEquityCents)-BigInt(eq.opening.openingEquityCents)),'');
  row('equity_movement','','Cash capital','',eq.movement.capitalMovementCents,'',eq.movement.capitalReference);
  row('equity_movement','','Noncash equity','',eq.movement.noncashEquityCents,'','');
  row('equity_movement','','Current earnings','',eq.movement.currentEarningsCents,'','');
  for(const item of report.exceptions)row('variance',item.code,'Reviewed explanation','','','',item.explanation,item.reviewEdition.sha256);
  row('commentary','','Approved comparative commentary','','','',report.commentary);
  row('periods','','Prior and current close','','','',basis.periods.prior+' / '+basis.periods.current);
  for(const side of ['prior','current'])row('source','',side,'','','',basis.periods[side],basis.sources[side].sha256);
  const bytes=lines.join('\r\n')+'\r\n';
  return {bytes,approval:edition(event),packetSha256,csvSha256:byteHash(bytes),rowCount:lines.length-1,filename:'comparative-'+basis.periods.current+'-r'+event.revision+'.csv'};
}
