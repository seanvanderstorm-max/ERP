import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {absorbedCostKinds,actualCostKinds,checkPosition,checkPositionEvidence,checkSources,positionTotals} from '../src/lib/service-position.mjs';

test('billing reconciliation pins both histories and preserves its evidence filter across pages',async()=>{
  const ctx={branchIds:['north']},head={jobId:crypto.randomUUID(),ticketId:crypto.randomUUID(),ticketRevision:3,ticketSha256:'a'.repeat(64),revision:1,latestSha256:'b'.repeat(64)};
  const totals=Object.fromEntries(Object.keys(positionTotals).map(k=>[k,'0']));
  const report={...head,branchId:'north',flags:['unallocated'],counts:{unallocated:1,unpriced:0,held:0,stale:0,awaitingReview:0,awaitingInvoice:0,awaitingReconciliation:0,readyToHandoff:0,handedOff:0,reconciled:0},totals:{...totals,actualCents:'6650',unallocatedCents:'6650'},
    actualByKind:{...Object.fromEntries(Object.keys(actualCostKinds).map(k=>[k,'0'])),labor_cost:'6650'},
    absorbedByKind:Object.fromEntries(Object.keys(absorbedCostKinds).map(k=>[k,'0'])),
    sourceCount:4,positionSha256:await handoffReportHash({version:1,...head})};
  await checkPosition(report,ctx,report);
  await assert.rejects(checkPosition({...report,revision:2},ctx,report));
  await assert.rejects(checkPosition(report,{branchIds:[]},report));
  await assert.rejects(checkPosition({...report,totals:{...report.totals,observedNetCents:'2'}},ctx,report));
  await assert.rejects(checkPosition({...report,actualByKind:{...report.actualByKind,part_cost:'1'}},ctx,report));
  await assert.rejects(checkPosition({...report,flags:[]},ctx,report));
  await assert.rejects(checkPosition({...report,sourceCount:3},ctx,report));
  const source={id:crypto.randomUUID(),kind:'labor_cost',title:'Labor cost',revision:1,sha256:'b'.repeat(64),stream:'commercial',categories:['actual','unallocated'],amountCents:'6650'};
  const page={positionSha256:report.positionSha256,items:[source],nextAfterId:source.id};
  checkSources(page,report,'actual',null,25);checkSources(page,report,'unallocated',null,25);
  assert.throws(()=>checkSources(page,report,'credit',null,25));assert.throws(()=>checkSources(page,report,'all',source.id,25));
  assert.throws(()=>checkSources({...page,positionSha256:'c'.repeat(64)},report,'all',null,25));
  const raw={id:source.id,kind:source.kind,revision:1,previousSha256:null,jobId:head.jobId,ticketId:head.ticketId,values:{rateCents:4200},amountCents:'6650'};
  const e={...raw,sha256:await handoffReportHash(raw)},detail={event:e,stream:'commercial',form:{kind:'labor_cost',fields:[]},references:{}};
  await checkPositionEvidence(detail,{...source,sha256:e.sha256},report);
  await assert.rejects(checkPositionEvidence(detail,source,report));
  await assert.rejects(checkPositionEvidence({...detail,references:{labor:source}},{...source,sha256:e.sha256},report));
});
