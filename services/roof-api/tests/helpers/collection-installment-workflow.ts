import {collectionPromiseFixture,externalOnJob} from './collection-promise.js';
import {savedCollectionEvent} from './collection-dispute.js';
export async function installmentFixture(){
 const f=await collectionPromiseFixture();try{
  const promise=savedCollectionEvent(await f.postP('',f.offer)),source=await externalOnJob(f);
  const match=savedCollectionEvent(await f.postP('/'+promise.id,{action:'match_promise_receipt',expectedRevision:promise.revision,expectedSha256:promise.sha256,
   termsSha256:promise.sha256,source,amountCents:'2000',sourceReference:'Twenty dollars of this applied receipt were allocated to the first installment'}));
  return {...f,promise,match};
 }catch(e){await f.close();throw e;}
}