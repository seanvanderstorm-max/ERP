import {randomUUID} from 'node:crypto';
import {billingLine,billingWorkpaperFixture} from './wip-billing-reconciliation.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const positionDraft=(s:V)=>({action:'prepare_position',expectedRevision:s.revision,expectedSha256:s.sha256,candidateSha256:s.candidate.sha256,reason:'Checked independently accepted earnings and verified gross billings for this cutoff.'});
export const positionDecision=(s:V,p:V,decision='accept')=>({action:'review_position',expectedRevision:s.revision,expectedSha256:s.sha256,targetId:p.id,targetSha256:p.sha256,decision,reason:'Controller compared the cited original records and signed net position.'});
export async function positionFixture(){
  const f=await billingWorkpaperFixture();try{
    const P='/wip-workpaper/positions/'+f.cutoff,position=async(who='writer')=>(await f.get(P,who)).json();
    await f.make('6800000');const measure=await f.accept(wipSaved(await f.post(f.M,f.prepareMeasurement(await f.measurement()))));
    await f.recordBill(billingLine({grossCents:'3500000',retainedCents:'350000'}));const billing=wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));
    const prepare=async()=>wipSaved(await f.post(P,positionDraft(await position()))),decide=async(p:V,decision='accept')=>wipSaved(await f.post(P,positionDecision(await position(),p,decision),randomUUID(),'reviewer'));
    return {...f,P,measure,billing,position,preparePosition:prepare,decidePosition:decide};
  }catch(e){await f.close();throw e;}
}
