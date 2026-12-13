import test from 'node:test';
import assert from 'node:assert/strict';
import {filingCommand,validFilingList,verifyFilingEvents} from '../src/lib/depreciation-filings.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const actor='Collector',createdAt='2026-11-21T02:00:00Z';
const prepared={...pin(4),action:'prepare_packet',data:{version:1,title:'Original',totalRequestedCents:'75900'}};
const accepted={...pin(5),action:'review_packet',createdAt,data:{packet:pin(4),decision:'accept'}};
const candidate={packetVersion:1,packet:pin(4),review:pin(5),title:'Original',totalRequestedCents:'75900'};
const data={...candidate,filingId:pin(6).id,filedDate:'2026-11-20',carrierReference:'Carrier 673',channel:null,recipientName:null,evidence:{kind:'external_reference',reference:'Receipt',sha256:null}};
const event={...pin(6),action:'record_filing',actor,createdAt,data},entry={...data,event:pin(6),actor,createdAt,status:'recorded',voided:null};
test('a receipt pins its exact accepted edition even when another draft has been prepared',()=>{
  const later={...pin(7),action:'prepare_packet',data:{version:2,title:'Revised',totalRequestedCents:'90000'}};
  assert.ok(verifyFilingEvents({items:[entry],current:entry},[prepared,accepted,event,later]));
  assert.equal(verifyFilingEvents({items:[entry],current:entry},[prepared,{...accepted,data:{...accepted.data,decision:'return'}},event]),false);
  assert.equal(validFilingList({items:[entry],current:null}),false);
  assert.equal(verifyFilingEvents({items:[entry],current:entry},[prepared,{...accepted,createdAt:'2026-11-22T18:00:00Z'},event]),false);
});
test('voiding recognizes only the original immutable receipt and current reflects the active filings',()=>{
  const fact={filingId:entry.filingId,filingSha256:event.sha256,reason:'Wrong reference',sourceReference:'Correction note'};
  const voided={...pin(7),actor,createdAt,action:'void_filing_receipt',data:fact},row={...entry,status:'voided',voided:{reason:fact.reason,sourceReference:fact.sourceReference,actor,createdAt,event:pin(7)}};
  assert.ok(verifyFilingEvents({items:[row],current:null},[prepared,accepted,event,voided]));
  assert.equal(verifyFilingEvents({items:[row],current:null},[prepared,accepted,event,{...voided,data:{...fact,filingSha256:pin(9).sha256}}]),false);
});
test('the receipt date comes from actual filing, with the accepted Chicago day as its lower bound',()=>{
  const report={file:{packetReviews:{items:[{event:pin(5),decision:'accept',createdAt}]}},revision:5,sha256:pin(5).sha256,filingCandidates:[candidate],canRecordFiling:true};
  const form={action:'record_filing',packetVersion:'1',reviewSha256:pin(5).sha256,filedDate:'2026-11-20',carrierReference:'Portal receipt',channel:'',recipientName:'',evidence:data.evidence};
  const output=filingCommand(report,form,'2026-11-21');assert.equal(output.packetSha256,pin(4).sha256);assert.equal(output.channel,null);
  assert.throws(()=>filingCommand(report,{...form,filedDate:'2026-11-19'},'2026-11-21'));
  assert.throws(()=>filingCommand(report,{...form,filedDate:'2026-11-22'},'2026-11-21'));
});
