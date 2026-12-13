import {installmentFixture} from './collection-installment-workflow.js';
import {externalOnJob} from './collection-promise.js';
import {savedCollectionEvent} from './collection-dispute.js';
export async function overdueFixture(){
 const f=await installmentFixture();try{
  const p=savedCollectionEvent(await f.postP('',{...f.offer,promisedBy:'Fully paid installment',promisedCents:'1000'})),source=await externalOnJob(f);
  savedCollectionEvent(await f.postP('/'+p.id,{action:'match_promise_receipt',expectedRevision:p.revision,expectedSha256:p.sha256,termsSha256:p.sha256,source,
   amountCents:'1000',sourceReference:'Settled second installment'}));return f;
 }catch(e){await f.close();throw e;}
}