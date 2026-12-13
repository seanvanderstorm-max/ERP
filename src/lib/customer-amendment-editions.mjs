import {amendmentHash,positiveRevision} from './customer-amendments.mjs';
import {handoffByteHash} from './claim-handoff.mjs';

const validFile=v=>typeof v==='string'&&v.length<=200&&/\.html$/i.test(v)&&!/[<>:"/\\|?*\x00-\x1F]/.test(v);
export function validCustomerEdition(e,amendmentId){
  return Boolean(e&&typeof e.id==='string'&&e.amendmentId===amendmentId&&positiveRevision(e.revision)&&amendmentHash(e.sha256)&&
    positiveRevision(e.pricedRevision)&&e.approvalRevision===e.pricedRevision+1&&amendmentHash(e.approvalSha256)&&amendmentHash(e.pricedSha256)&&
    amendmentHash(e.contentSha256)&&Number.isSafeInteger(e.byteLength)&&e.byteLength>0&&validFile(e.filename)&&e.mediaType==='text/html'&&
    typeof e.actor==='string'&&Number.isFinite(Date.parse(e.createdAt)));
}
export function validCustomerEditionPage(page,amendmentId,before=null){
  if(!page||!Number.isSafeInteger(page.revision)||page.revision<0||(page.revision===0?page.sha256!==null:!amendmentHash(page.sha256))||
    page.approval!==null&&!(page.approval&&typeof page.approval.id==='string'&&positiveRevision(page.approval.revision)&&amendmentHash(page.approval.sha256))||
    !Array.isArray(page.items)||page.items.length>25)return false;
  let prior=before??page.revision+1;
  for(const e of page.items){if(e.revision!==prior-1||!validCustomerEdition(e,amendmentId))return false;prior=e.revision;}
  if(before===null&&page.revision>0&&page.items[0]?.sha256!==page.sha256)return false;
  return page.nextBeforeRevision===null||page.items.length>0&&page.nextBeforeRevision===prior;
}
export async function checkedCustomerEditionFile(edition,blob){
  if(!(blob instanceof Blob)||blob.size!==edition.byteLength||await handoffByteHash(await blob.arrayBuffer())!==edition.contentSha256)
    throw Error('The downloaded file differs from its saved edition. Refresh the edition and retry.');
  return blob;
}
