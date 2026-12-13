import {sealedEvidence} from './group-seal.js';
import {conflict,eventField,note,noteField,pin,type Rule} from './model.js';
export const actions:Rule[]=[{
  phase:'P9AZ',action:'seal_group_close',title:'Seal the independently approved group close',scope:'group',review:true,
  fields:[eventField('approval','Approved close to seal','review_group_close'),noteField],
  async execute(env,d){
    const approval=pin(d.approval),evidence=await sealedEvidence(env,approval);
    if(env.history.some(e=>e.action==='seal_group_close'&&e.data.approval.sha256===approval.sha256))
      return conflict('This approved close already has a historical seal.');
    return {data:{approval,reason:note(d.reason)},result:{evidenceSha256:evidence.evidenceSha256,packetSha256:evidence.packet.packetSha256,
      sourceCount:evidence.trial.sourceEditions.length,accountCount:evidence.traces.length,netIncomeCents:evidence.income.netIncomeCents}};
  }
}];
