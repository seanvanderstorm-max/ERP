import {createHash} from 'node:crypto';
import {proposalHash} from '../proposals/presentation.js';
import {corrupt,requireEvent,type Env,type V} from './model.js';
import {outlookPacket} from './outlook-approval.js';

function textCell(value:string){
  const protectedText=/^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(value)?"'"+value:value;
  return '"'+protectedText.replaceAll('"','""')+'"';
}
export function outlookCSV(env:Env,raw:V){
  const approval=requireEvent(env,raw,'approve_outlook');
  const outlook=requireEvent(env,approval.data.outlook,'build_rolling_outlook');
  const packet=outlookPacket({...env,history:env.history.slice(0,approval.revision-1)},outlook);
  if(proposalHash(packet)!==proposalHash(approval.result))return corrupt();
  const {reportSha256,...report}=outlook.result;
  if(proposalHash(report)!==reportSha256||reportSha256!==packet.reportSha256)return corrupt();
  const data:string[]=[];
  const header='row_type,currency,month,basis,account_code,label,classification,branch,department,budget_cents,actual_cents,outlook_cents,profit_impact_cents,explanation,source_sha256,approved_packet_sha256,scenario_label,scenario_revision';
  function row(cells:string[],basis:V){
    data.push([...cells,textCell(basis.scenarioLabel??''),basis.scenarioComparison?.revision??''].join(','));
  }
  for(const m of report.months){
    const source=m.seal?.sha256??m.scenarioComparison?.sha256??report.baseline.sha256;
    for(const r of m.rows){
      const explanation=packet.explanations.find(e=>e.month===m.month&&e.account===r.account)?.explanation??'';
      row(['account','USD',m.month,m.basis,textCell(r.account),textCell(r.label),r.classification,'','',
        r.budgetCents,r.actualCents??'',r.amountCents,r.profitImpactCents??'',textCell(explanation),source,packet.packetSha256],m);
    }
    for(const a of m.allocations??[]){
      for(const d of a.dimensions)row(['dimension','USD',m.month,m.basis,textCell(a.account),'','',textCell(d.branch??''),textCell(d.department??''),
        d.budgetCents,d.actualCents,'','',textCell(a.reference),a.edition.sha256,packet.packetSha256],m);
      row(['unallocated_actual','USD',m.month,m.basis,textCell(a.account),'','','','','',a.unallocatedCents,'','','',a.edition.sha256,packet.packetSha256],m);
    }
    row(['month_total','USD',m.month,m.basis,'',textCell('Monthly net income'),'','','',m.budgetNetIncomeCents,
      m.basis==='actual'?m.netIncomeCents:'',m.netIncomeCents,m.profitImpactCents??'','',source,packet.packetSha256],m);
  }
  row(['year_total','USD','','outlook','',textCell('Fiscal year net income'),'','','',packet.baselineNetIncomeCents,'',packet.netIncomeCents,
    packet.profitImpactCents,'',reportSha256,packet.packetSha256],report);
  const bytes=[header,...data,''].join('\r\n');
  return {bytes,filename:'roofus-operating-outlook-'+report.months[0].month+'-'+report.throughMonth+'-v'+approval.revision+'.csv',
    rowCount:data.length,csvSha256:createHash('sha256').update(bytes,'utf8').digest('hex'),packetSha256:packet.packetSha256,
    netIncomeCents:packet.netIncomeCents,baselineNetIncomeCents:packet.baselineNetIncomeCents,profitImpactCents:packet.profitImpactCents};
}
