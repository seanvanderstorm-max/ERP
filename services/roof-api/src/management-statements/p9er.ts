import {preparedManagementPacket} from './management-packet.js';
import {edition,note,rule} from './model.js';
export const actions=[rule('P9ER',(env,d)=>{
  const {packet,packetSha256,comment}=preparedManagementPacket(env,d.commentary);
  return {data:{commentary:edition(comment),reason:note(d.reason)},result:{month:packet.month,company:packet.company,packetSha256,packet}};
})];
