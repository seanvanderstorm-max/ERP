import {randomUUID} from 'node:crypto';
import {saveRollforward} from './wip-rollforward.js';
import {reconcilingFixture} from './wip-reconciling-item.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const closeCmd=(s:V)=>({action:'prepare_close',expectedRevision:s.revision,expectedSha256:s.sha256,candidateSha256:s.candidate.sha256,reason:'Checked the dated position, rollforward, posted billing, control scope and outstanding items.'});
export const closeAction=(action:string,s:V,t:V,decision='accept')=>({action,expectedRevision:s.revision,expectedSha256:s.sha256,targetId:t.id,targetSha256:t.sha256,
  ...(action==='request_reopen'?{}:{decision}),reason:action==='request_reopen'?'Reopening is required to correct the dated source proof.':'Independent controller checked the selected snapshot and correction lineage.'});
export async function closeFixture(){
  const f=await reconcilingFixture();try{
    const item=await f.openItem(),Z=f.P+'/close',R=f.P+'/rollforward';wipSaved(await f.post(R,saveRollforward((await f.get(R)).json())));
    const closeState=async(who='writer')=>(await f.get(Z,who)).json(),prepareClose=async()=>wipSaved(await f.post(Z,closeCmd(await closeState())));
    const decide=async(action:string,target:V,mode='accept')=>wipSaved(await f.post(Z,closeAction(action,await closeState(),target,mode),randomUUID(),action==='request_reopen'?'writer':'reviewer'));
    return {...f,Z,R,item,closeState,prepareClose,decideClose:decide};
  }catch(e){await f.close();throw e;}
}
