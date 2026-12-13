import {preparedManagementPacket} from './management-packet.js';
import {conflict,edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9ES',(env,d)=>{
  const prepared=requireEvent(env,d.packet,'prepare_management_packet'),{packet,packetSha256,preparers}=preparedManagementPacket(env,prepared.data.commentary);
  if(packetSha256!==prepared.result.packetSha256)return conflict('The management evidence changed. Prepare the current packet before approval.');
  if(prepared.actor===env.ctx.subject||preparers.has(env.ctx.subject))return conflict('A different person must approve the management statement packet.');
  if(env.history.some(e=>e.action==='approve_management_packet'&&e.data.packet.sha256===prepared.sha256))
    return conflict('This packet already has an independent approval.');
  return {data:{packet:edition(prepared),reason:note(d.reason)},result:{packetSha256,company:packet.company,month:packet.month,preparedBy:prepared.actor,packet:edition(prepared)}};
})];
