import {stableJSON} from '../estimates/service.js';
import {approvedStatement,byteHash} from './statement-export.js';
import {edition,type Env,type V} from './model.js';
export function comparativeJSON(env:Env,approval:V){
  const {event,report,packetSha256}=approvedStatement(env,approval);
  const packet={approval:edition(event),approvedBy:event.actor,approvedAt:event.createdAt,packetSha256,report};
  const bytes=stableJSON(packet)+'\n';
  return {bytes,approval:edition(event),packetSha256,jsonSha256:byteHash(bytes),filename:'comparative-'+report.basis.periods.current+'-r'+event.revision+'.json'};
}
