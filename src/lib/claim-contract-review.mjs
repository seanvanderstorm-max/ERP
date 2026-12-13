const fail=()=>{throw Error('The claim, supplement or contract context could not be verified. Refresh and try again.');};
const positive=n=>Number.isSafeInteger(n)&&n>0;
const text=x=>typeof x==='string';
const same=(a,b)=>text(a)&&text(b)&&a.toLowerCase()===b.toLowerCase();
const uuid=x=>text(x)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);

// Existing supplement lists are live pages, not a shared snapshot. Require an
// explicit terminal cursor and strictly increasing IDs; never publish a
// partial list if a page is missing, malformed, repeated or too large.
export async function loadReviewSupplements(api,claimId){
 if(!api||typeof api.request!=='function'||!uuid(claimId))return fail();
 const items=[];let after=null;
 while(true){
  const q=new URLSearchParams({claimId,limit:'100',...(after?{afterId:after}:{})});
  const out=await api.request('/v1/supplements?'+q);
  if(!out||!Array.isArray(out.items)||out.items.length>100||!Object.hasOwn(out,'nextCursor'))return fail();
  let last=after;
  for(const row of out.items){if(!uuid(row?.id)||last&&row.id.toLowerCase()<=last.toLowerCase())return fail();last=row.id;items.push(row);}
  if(out.nextCursor===null)return items;
  if(!uuid(out.nextCursor)||!out.items.length||!same(out.nextCursor,last))return fail();
  after=out.nextCursor;
 }
}

// This checks the identity and revision boundaries of independently fetched
// observations. It does not establish carrier approval or financial authority.
export function verifyClaimContractReview({job,claim,supplements,contract}){
 if(!job||!claim||!same(job.id,claim.jobId)||!same(job.branchId,claim.branchId)||!positive(job.revision)||!positive(claim.revision)||!claim.source||!same(claim.source.branchId,job.branchId)||!same(claim.source.customerId,job.customerId)||!same(claim.source.propertyId,job.propertyId)||!positive(claim.source.revision)||claim.source.revision>job.revision||!claim.data||!text(claim.data.carrier)||!text(claim.data.claimReference)||!Array.isArray(supplements))return fail();
 const ids=new Set();
 for(const item of supplements){
  const source=item?.source;
  if(!item||!text(item.id)||ids.has(item.id.toLowerCase())||!same(item.claimId,claim.id)||!same(item.jobId,job.id)||!same(item.branchId,job.branchId)||!positive(item.revision)||!source||!same(source.jobId,job.id)||!same(source.branchId,job.branchId)||!positive(source.claimRevision)||source.claimRevision>claim.revision||!same(source.claimSnapshot?.id,claim.id)||source.claimSnapshot?.revision!==source.claimRevision||typeof item.sourceStale!=='boolean'||item.sourceStale!==(source.claimRevision!==claim.revision)||!item.data||!text(item.data.title)||!text(item.data.status)||typeof item.data.requestedCents!=='string'||!/^(0|[1-9]\d{0,14})$/.test(item.data.requestedCents)||!(item.data.responseCents===null||typeof item.data.responseCents==='string'&&/^(0|[1-9]\d{0,14})$/.test(item.data.responseCents)))return fail();
  ids.add(item.id.toLowerCase());
 }
 if(contract!==null){
  const r=contract?.record,c=contract?.conversion,s=c?.snapshot;
  if(!r||!c||!s||!same(r.jobId,job.id)||!same(r.branchId,job.branchId)||!same(r.customerId,job.customerId)||!same(r.propertyId,job.propertyId)||r.state!=='converted'||!positive(r.revision)||!text(r.title)||!same(c.jobId,job.id)||!same(c.contractId,r.id)||!positive(c.contractRevision)||!same(s.job?.id,job.id)||!same(s.contractId,r.id)||s.contractRevision!==c.contractRevision||!same(s.job?.branchId,job.branchId)||!same(s.job?.customerId,job.customerId)||!same(s.job?.propertyId,job.propertyId)||s.mode!=='synthetic'||s.legalAccepted!==false||!s.handoff||typeof s.handoff!=='object')return fail();
 }
 return {job,claim,supplements,contract};
}

export function sameReviewScope(a,b){
 if(!a||!b||!['subject','tenantId','entityId'].every(k=>text(a[k])&&a[k].length>0&&text(b[k])&&b[k].length>0)||!Array.isArray(a.branchIds)||!Array.isArray(b.branchIds)||!Array.isArray(a.grants)||!Array.isArray(b.grants)||!a.branchIds.every(text)||!b.branchIds.every(text)||!a.grants.every(text)||!b.grants.every(text))return false;
 const norm=x=>JSON.stringify([x.subject,x.tenantId.toLowerCase(),x.entityId.toLowerCase(),[...x.branchIds].map(v=>v.toLowerCase()).sort(),[...x.grants].sort()]);
 return norm(a)===norm(b);
}
