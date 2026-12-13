import {validCollectionData,verifyCollectionObservation} from './claim-collection-observation.mjs';

const fail=()=>{throw Error('The observation history could not be verified. Refresh and try again.');};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const same=(a,b)=>uuid(a)&&uuid(b)&&a.toLowerCase()===b.toLowerCase();

export async function listAllCollectionObservations(api,claim,ctx){
 const items=[];let after=null;
 while(true){
  const response=await api.collectionObservationsPage(claim.id,after);
  if(!response||!Array.isArray(response.items)||response.items.length>100||!Object.hasOwn(response,'nextCursor'))return fail();
  let last=after;
  for(const item of response.items){verifyCollectionObservation(item,claim,ctx);const next=item.id.toLowerCase();if(last&&next<=last)return fail();last=next;items.push(item);}
  if(response.nextCursor===null)return items;
  if(!uuid(response.nextCursor)||!response.items.length||response.nextCursor.toLowerCase()!==last)return fail();after=last;
 }
}

export async function allCollectionObservationHistory(api,record,claim,ctx){
 const versions=[];let after=0;
 while(true){
  const response=await api.collectionObservationVersionsPage(record.id,after);
  if(!response||!Array.isArray(response.versions)||response.versions.length>100||!Object.hasOwn(response,'nextVersion'))return fail();
  for(const v of response.versions){
   const s=v?.snapshot;
   if(!s||!Number.isSafeInteger(v.number)||v.number!==after+1||v.number>record.revision||v.action!==(v.number===1?'create':'update')||s.revision!==v.number||!same(s.id,record.id)||!same(s.claimId,claim.id)||!same(s.jobId,claim.jobId)||!same(s.branchId,claim.branchId)||!same(s.tenantId,ctx.tenantId)||!same(s.entityId,ctx.entityId)||!same(s.source?.claimVersionId,record.source.claimVersionId)||!same(s.source?.jobId,claim.jobId)||!same(s.source?.branchId,claim.branchId)||s.source?.claimRevision!==record.source.claimRevision||!same(s.source?.claimSnapshot?.id,claim.id)||s.source?.claimSnapshot?.revision!==record.source.claimRevision||!validCollectionData(s.data))return fail();
   after=v.number;versions.push(v);
  }
  if(response.nextVersion===null){if(after!==record.revision)return fail();return versions;}
  if(!Number.isSafeInteger(response.nextVersion)||!response.versions.length||response.nextVersion!==after)return fail();
 }
}
