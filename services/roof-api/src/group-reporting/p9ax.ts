import {closePacket} from './group-close.js';
import {assessOwnership} from './ownership-basis.js';
import {conflict,corrupt,edition,eventField,field,historical,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[assessOwnership,{
  phase:'P9AX',action:'prepare_group_close',title:'Prepare a group close for review',scope:'group',
  fields:[eventField('trial','Adjusted trial balance','build_adjusted_group_trial'),eventField('balanceSheet','Group balance sheet','prepare_group_balance_sheet'),
    eventField('incomeStatement','Group income statement','prepare_group_income_statement'),noteField],
  async execute(env,d){
    const {packet}=await closePacket(env,d,true);
    return {data:{trial:packet.trial,balanceSheet:packet.balanceSheet,incomeStatement:packet.incomeStatement,ownershipAssessments:packet.ownership.map(o=>o.assessment),reason:note(d.reason)},result:{packet}};
  }
},{
  phase:'P9AX',action:'review_group_close',title:'Review the prepared group close',scope:'group',review:true,
  fields:[eventField('prepared','Prepared group close','prepare_group_close'),field('decision','Close decision','select',['approve','request_changes']),noteField],
  async execute(env,d){
    const prepared=historical(env,d.prepared,'prepare_group_close');
    if(prepared.actor===env.ctx.subject)return conflict('A different person must review the prepared close.');
    if(!['approve','request_changes'].includes(d.decision))return conflict('Choose a supported close decision.');
    if(env.history.some(e=>e.action==='review_group_close'&&e.data.prepared.sha256===prepared.sha256))return conflict('This prepared close already has a decision.');
    const {packet}=await closePacket(env,prepared.data,d.decision==='approve');
    if(d.decision==='approve'&&packet.ownership.some(o=>o.actor===env.ctx.subject))return conflict('Another controller must review the subsidiary ownership assessments.');
    if(packet.packetSha256!==prepared.result.packet.packetSha256)return corrupt();
    return {data:{prepared:edition(prepared),decision:d.decision,reason:note(d.reason)},result:{decision:d.decision,packetSha256:packet.packetSha256,netIncomeCents:packet.netIncomeCents}};
  }
}];
