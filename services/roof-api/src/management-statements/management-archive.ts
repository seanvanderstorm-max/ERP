import {stableJSON} from '../estimates/service.js';
import {approvedManagement,byteSha} from './management-export.js';
import {edition,type Env,type V} from './model.js';
export function managementJSON(env:Env,ref:V){
  const {event,prepared,packet,packetSha256}=approvedManagement(env,ref);
  const bytes=stableJSON({approval:edition(event),approvedBy:event.actor,approvedAt:event.createdAt,approvalNote:event.data.reason,
    preparation:edition(prepared),preparedBy:prepared.actor,preparedAt:prepared.createdAt,packetSha256,report:packet})+'\n';
  return {bytes,approval:edition(event),packetSha256,jsonSha256:byteSha(bytes),filename:'management-'+packet.month+'-r'+event.revision+'.json'};
}
