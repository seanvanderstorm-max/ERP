import {decisionStatusNames,validCustomerDecision} from './amendment-decisions.mjs';
import {validPresentationReceipt} from './amendment-presentations.mjs';
import {validAuthority,validInstrumentEvent} from './amendment-instruments.mjs';
import {handoffByteHash,handoffReportHash} from './retained-report-hash.mjs';

export const authorityQueuePath='/v1/customer-authority-queue';
export const authorityActions={
  price_draft:'Price the draft',review_price:'Review the price',correct_price:'Correct returned pricing',
  prepare_edition:'Prepare a customer edition',record_presentation:'Record presentation',replace_presentation:'Replace the pending presentation',
  await_customer:'Await customer response',correct_signature:'Correct returned signature evidence',verify_signature:'Verify signature evidence',
  review_counteroffer:'Review the counteroffer',prepare_counter_revision:'Prepare the counteroffer revision',
  verify_signed_instrument:'Verify the later signed instrument',none:'No outstanding action'
};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pin=v=>v&&uuid(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&digest(v.sha256);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const matches=(v,f)=>v?.branchId===f.branchId&&v.status===f.status&&v.search===f.search;
const signed=v=>typeof v==='string'&&/^(0|-?[1-9]\d*)$/.test(v);
function fail(){throw Error('The customer authority queue could not be verified. Refresh the queue.');}
function checkRows(items,f,cursor=null){
  if(!Array.isArray(items))fail();
  let last=cursor;
  for(const r of items){
    if(!r||!uuid(r.amendmentId)||last&&r.amendmentId<=last||!uuid(r.claimId)||!uuid(r.jobId)||!uuid(r.customerId)||r.branchId!==f.branchId||
      ![r.title,r.jobNumber,r.jobName,r.claimReference,r.customerName].every(text)||!['open','closed'].includes(r.status)||
      f.status!=='all'&&r.status!==f.status||!Object.hasOwn(authorityActions,r.nextAction)||
      r.preparationAction!==null&&!Object.hasOwn(authorityActions,r.preparationAction)||!Object.hasOwn(decisionStatusNames,r.decisionStatus)||
      !pin(r.amendment)||!pin(r.supplementEdition)||!uuid(r.supplementEdition.supplementId)||
      r.proposedNetCents!==null&&!signed(r.proposedNetCents)||
      r.customerEdition!==null&&(!pin(r.customerEdition)||!digest(r.customerEdition.contentSha256))||
      r.presentation!==null&&!validPresentationReceipt(r.presentation,r.amendmentId)||
      (r.decision===null?r.decisionStatus!=='pending':!validCustomerDecision(r.decision,{amendmentId:r.amendmentId,base:{customerId:r.customerId}})||r.decision.decisionStatus!==r.decisionStatus)||
      (r.status==='closed')!==(r.nextAction==='none')||
      r.effectiveAuthority!==null&&!validAuthority(r.effectiveAuthority)||r.pendingInstrument!==null&&!validInstrumentEvent(r.pendingInstrument,r))fail();
    last=r.amendmentId;
  }
}
export function verifyAuthorityQueuePage(page,filters,limit,cursor=null){
  if(!matches(page,filters)||typeof page.canExport!=='boolean')fail();
  checkRows(page.items,filters,cursor);
  if(page.items.length>limit||page.nextAfterId!==null&&(!page.items.length||page.nextAfterId!==page.items.at(-1).amendmentId))fail();
  return page;
}
export function verifyAuthorityPreview(preview,filters){
  if(!matches(preview,filters)||!Number.isSafeInteger(preview.count)||preview.count<0||!digest(preview.sha256))fail();
  return preview;
}
export async function verifyAuthorityPack(response,preview){
  const expectedFile=response.headers.get('x-content-sha256'),exportId=response.headers.get('x-export-id');
  if(!digest(expectedFile)||!uuid(exportId)||response.headers.get('x-snapshot-sha256')!==preview.sha256||
    !response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))fail();
  const bytes=await response.arrayBuffer();
  if(await handoffByteHash(bytes)!==expectedFile)fail();
  const pack=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!matches(pack,preview)||pack.format!=='roofus-customer-authority-queue-v1'||pack.exportId!==exportId||pack.sha256!==preview.sha256||
    !Number.isFinite(Date.parse(pack.capturedAt))||pack.count!==preview.count||!Array.isArray(pack.items)||pack.items.length!==pack.count)fail();
  checkRows(pack.items,preview);
  const {format,branchId,status,search,count,items}=pack;
  if(await handoffReportHash({format,branchId,status,search,count,items})!==preview.sha256)fail();
  return {exportId,blob:new Blob([bytes],{type:'application/json'})};
}
