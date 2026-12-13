import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffByteHash,handoffReportHash,verifyHandoff,verifyHandoffDownload} from '../src/lib/claim-handoff.mjs';
const claim={id:'claim',jobId:'job',branchId:'branch'},digest='a'.repeat(64);
const report={format:'roofus-claim-handoff-v1',financialEffect:'none',claim:{id:claim.id,sha256:digest},
  job:{id:claim.jobId,branchId:claim.branchId},comparison:{carrier:null,contractor:null,carrierSubtotalCents:null,contractorSubtotalCents:null,differenceCents:null,lines:[]},
  worksheet:{status:'missing',latest:null},carrierStatement:null,supplements:{count:0,requestedCents:null,activeLinkedCents:null,items:[]},
  heldChecks:{count:0,faceCents:null,releasedCents:null,remainingCents:null,items:[]},missingEvidence:['carrier_estimate','contractor_scope','variance_worksheet','carrier_statement','supplements','held_checks']};
const preview={report,capturedAt:'2026-10-10T12:30:45Z',snapshotSha256:await handoffReportHash(report)};
test('signed snapshot verification distinguishes unknown totals from $0 and rejects mismatched claims',async()=>{
  assert.equal(await verifyHandoff(preview,claim),report);
  await assert.rejects(verifyHandoff(preview,{...claim,id:'other'}));
  await assert.rejects(verifyHandoff({...preview,report:{...report,supplements:{...report.supplements,requestedCents:'0'}}},claim));
  await assert.rejects(verifyHandoff({...preview,snapshotSha256:digest},claim));
});
test('only bytes from the exact reviewed snapshot become a download',async()=>{
  const exportId='11111111-1111-4111-8111-111111111111',bytes=new TextEncoder().encode(JSON.stringify({...preview,exportId}));
  const headers={'content-type':'application/json','x-content-sha256':await handoffByteHash(bytes),'x-snapshot-sha256':preview.snapshotSha256,'x-export-id':exportId};
  const approved=await verifyHandoffDownload(new Response(bytes,{headers}),preview,claim);
  assert.equal(approved.blob.size,bytes.length);assert.equal(approved.id,exportId);
  await assert.rejects(verifyHandoffDownload(new Response(bytes,{headers:{...headers,'x-content-sha256':digest}}),preview,claim));
  await assert.rejects(verifyHandoffDownload(new Response(bytes,{headers:{...headers,'x-snapshot-sha256':digest}}),preview,claim));
});
test('a returned worksheet needs an independent reviewer and a retained single-line reason',async()=>{
  const pin={revision:1,sha256:digest,sourceReference:'Original estimate'};
  const latest={claimId:claim.id,jobId:claim.jobId,branchId:claim.branchId,sha256:digest,revision:2,
    previousSha256:digest,status:'returned',actor:'reviewer',preparedBy:'preparer',returnReason:'Clarify ridge length.',
    carrier:pin,contractor:pin,carrierSubtotalCents:'0',contractorSubtotalCents:'0',differenceCents:'0',lines:[]};
  async function verifyReturned(changes){
    const retained={...report,worksheet:{status:'returned',latest:{...latest,...changes}}};
    return verifyHandoff({...preview,report:retained,snapshotSha256:await handoffReportHash(retained)},claim);
  }
  assert.equal((await verifyReturned({})).worksheet.latest.returnReason,'Clarify ridge length.');
  for(const changes of [{actor:'preparer'},{returnReason:''},{returnReason:'Bad\nReturn'}])await assert.rejects(verifyReturned(changes));
});
