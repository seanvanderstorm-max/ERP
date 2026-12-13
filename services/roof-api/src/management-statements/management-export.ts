import {createHash} from 'node:crypto';
import {proposalHash} from '../proposals/presentation.js';
import {corrupt,edition,requireEvent,type Env,type V} from './model.js';

export function approvedManagement(env:Env,approval:V){
  const event=requireEvent(env,approval,'approve_management_packet'),prepared=requireEvent(env,event.data.packet,'prepare_management_packet');
  const packet=prepared.result.packet,packetSha256=proposalHash(packet);
  if(packetSha256!==prepared.result.packetSha256||packetSha256!==event.result.packetSha256||event.actor===prepared.actor)return corrupt();
  return {event,prepared,packet,packetSha256};
}
export const byteSha=(bytes:string)=>createHash('sha256').update(bytes,'utf8').digest('hex');
function csvText(input:unknown){
  let value=String(input??'');
  if(/^[\u0000-\u0020]*[=+@-]/.test(value)||/^[\r\n\t]/.test(value))value="'"+value;
  return '"'+value.replaceAll('"','""')+'"';
}
export function managementCSV(env:Env,ref:V){
  const {event,packet,packetSha256}=approvedManagement(env,ref);
  const rows=['month,currency,view,unit,account,label,original_cents,adjustment_cents,adjusted_cents,notes,source_sha256,packet_sha256,source_coverage_status,source_allocated_cents,source_unassigned_cents'];
  const row=(view:string,unit:string,account:string,label:string,original:string,adjusted:string,final:string,notes:string,source:string,coverage?:V)=>{
    rows.push([packet.month,packet.currency,view,csvText(unit),csvText(account),csvText(label),original,adjusted,final,csvText(notes),source,packetSha256,
      coverage?csvText(coverage.coverage):'',coverage?.allocatedCents??'',coverage?.unassignedCents??''].join(','));
  };
  const ctx=packet.reportingContext;
  for(const key of ['entityId','sourceBookId','sourceBookTitle','basis','periodStart','cutoff','currency','definitionVersion','sourceSealedAt'])
    row('report_context','Company','',key,'','','',ctx[key],ctx.sourceSeal.sha256);
  row('report_context','Company','','Frozen source close','','','',String(ctx.sourceSeal.revision),ctx.sourceSeal.sha256);
  for(const key of ['submission','approval'])
    row('policy','Company','',key,'','','',String(ctx.policy[key].revision),ctx.policy[key].sha256);
  row('policy','Company','','Definition of management allocation policy','','','',ctx.policy.kind,ctx.policy.sha256);
  for(const account of packet.source.coverage.rows)row('source_coverage','Company',account.account,account.label,account.companyCents,'','',
    account.coverage,account.allocation?.sha256??ctx.sourceSeal.sha256,account);
  for(const acct of packet.reconciliation.accounts)row('company_account','Company',acct.account,acct.label,acct.originalCents,
    acct.differenceCents,acct.adjustedCents,acct.classification,packet.source.statementSha256);
  for(const [dimension,units] of [['cost_center',packet.centers],['branch',packet.branches],['department',packet.departments]] as const){
    for(const unit of units){
      for(const a of unit.rows)row(dimension,unit.key??'Unassigned',a.account,a.label,a.originalCents,a.adjustmentCents,
        a.amountCents,unit.label,packet.reconciliation.rollupSha256);
      row(dimension+'_net_income',unit.key??'Unassigned','',unit.label,unit.original.netIncomeCents,
        String(BigInt(unit.totals.netIncomeCents)-BigInt(unit.original.netIncomeCents)),unit.totals.netIncomeCents,'',packet.reconciliation.rollupSha256);
    }
  }
  for(const entry of packet.adjustmentRegister){
    const t=entry.transfer;
    row('adjustment_register',String(t.fromCenter??'Unassigned')+' to '+String(t.toCenter??'Unassigned'),
        t.account,t.kind,'',t.transferCents,'',entry.status+': '+t.reference,entry.decision.sha256);
  }
  row('commentary','Company','','Approved management commentary','','','',packet.commentary,packet.editions.commentary.sha256);
  const bytes=rows.join('\r\n')+'\r\n';
  return {bytes,approval:edition(event),packetSha256,csvSha256:byteSha(bytes),rowCount:rows.length-1,filename:'management-'+packet.month+'-r'+event.revision+'.csv'};
}
