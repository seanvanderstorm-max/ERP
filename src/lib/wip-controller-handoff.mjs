import {digest,uid} from './collection-applications.mjs';
import {handoffByteHash} from './retained-report-hash.mjs';
import {verifyControllerHandoff} from './verify-wip-controller-handoff.mjs';
export const controllerHandoffPath=branch=>'/v1/branches/'+branch+'/wip-controller-handoff';
export function validHandoffReceipt(r,branch,cutoff){
  return uid(r?.id)&&r.branchId===branch&&r.cutoff===cutoff&&uid(r.actor)&&Number.isFinite(Date.parse(r.createdAt))&&!!r.reason?.trim()&&
    digest(r.packSha256)&&digest(r.byteSha256)&&Number.isSafeInteger(r.byteLength)&&r.byteLength>0&&r.financialEffect==='none'&&
    r.downloadPath===controllerHandoffPath(branch)+'/reviews/'+r.id+'/download';
}
export function validHandoffReceipts(v,branch,cutoff,after){
  if(!Array.isArray(v?.items))return false;
  let prior=after;for(const r of v.items){if(!validHandoffReceipt(r,branch,cutoff)||prior&&r.id<=prior)return false;prior=r.id;}
  return v.nextAfterId===null||!!v.items.length&&v.nextAfterId===prior;
}
export async function readHandoffDownload(response,receipt){
  const header=k=>response.headers.get(k);
  if(header('x-roofus-pack-sha256')!==receipt.packSha256||header('x-content-sha256')!==receipt.byteSha256||
    !header('content-type')?.toLowerCase().startsWith('application/json'))throw Error('The download headers differ from the selected authenticated receipt.');
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==receipt.byteLength||await handoffByteHash(bytes)!==receipt.byteSha256)throw Error('The downloaded file differs from the size or checksum on the receipt.');
  const pack=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),result=await verifyControllerHandoff(pack,receipt.packSha256);
  if(result.branchId!==receipt.branchId||result.cutoff!==receipt.cutoff||!result.receiptMatched)throw Error('The workpapers differ from the receipt branch or cutoff.');
  return new Blob([bytes],{type:'application/json'});
}
