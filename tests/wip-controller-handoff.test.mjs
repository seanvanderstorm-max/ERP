import test from 'node:test';
import assert from 'node:assert/strict';
import {controllerHandoffPath,readHandoffDownload,validHandoffReceipt,validHandoffReceipts} from '../src/lib/wip-controller-handoff.mjs';
import {canonicalReportJson,handoffByteHash,handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),branch=id(2),cutoff='2026-01-04',rid=id(3);
const totals={earnedCents:'0',grossBilledCents:'0',retainedIncludedCents:'0',billedExcludingRetainageCents:'0',positionCents:'0',overbilledCents:'0',underbilledCents:'0',
  openDifferenceCents:'0',jobCount:0,controlCount:0,uncontrolledCount:0,openItemCount:0,controlledPositionCents:'0',externalControlCents:null,differenceCents:null};
async function sample(){
  const body={format:'roofus-wip-controller-handoff-v1',scope:{branchId:branch,cutoff,currency:'USD'},coverage:{population:'branch_jobs_with_cutoff_activity',includedFrozenCount:0,knownWithoutAcceptedCloseCount:1,restrictedSourceScope:false},workpapers:[],financialEffect:'none',totals};
  const pack={...body,sha256:await handoffReportHash(body)},bytes=new TextEncoder().encode(canonicalReportJson(pack)+'\n');
  const receipt={id:rid,branchId:branch,cutoff,actor:id(4),createdAt:'2026-01-05T20:00:00Z',reason:'Reviewed the issued workpapers.',packSha256:pack.sha256,byteSha256:await handoffByteHash(bytes),byteLength:bytes.byteLength,financialEffect:'none',downloadPath:controllerHandoffPath(branch)+'/reviews/'+rid+'/download'};
  const headers={'content-type':'application/json','x-roofus-pack-sha256':receipt.packSha256,'x-content-sha256':receipt.byteSha256};return {receipt,headers,bytes};
}
test('receipt pagination keeps downloads pinned to the reviewed branch and receipt',async()=>{
  const {receipt}=await sample();assert.ok(validHandoffReceipt(receipt,branch,cutoff));assert.equal(validHandoffReceipt({...receipt,downloadPath:receipt.downloadPath.replace(branch,id(7))},branch,cutoff),false);
  assert.ok(validHandoffReceipts({items:[receipt],nextAfterId:rid},branch,cutoff,null));assert.equal(validHandoffReceipts({items:[receipt],nextAfterId:id(8)},branch,cutoff,null),false);
});
test('file bytes must agree with both independent receipt digests before a download is saved',async()=>{
  const {receipt,headers,bytes}=await sample();
  const verified=await readHandoffDownload(new Response(bytes,{headers}),receipt);assert.equal(verified.size,bytes.length);
  await assert.rejects(readHandoffDownload(new Response(bytes,{headers:{...headers,'x-roofus-pack-sha256':receipt.byteSha256}}),receipt),/headers/);
  const altered=bytes.slice();altered[altered.length-1]=32;await assert.rejects(readHandoffDownload(new Response(altered,{headers}),receipt),/checksum/);
});
