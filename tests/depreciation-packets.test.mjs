import test from 'node:test';
import assert from 'node:assert/strict';
import {packetCommand,packetForm,validPacket,validPacketComparison,validPacketPage,validPacketState} from '../src/lib/depreciation-packets.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const statement={...pin(1),recoverableDepreciationCents:'10000',sourceReference:'Carrier notice',statementDate:'2026-11-01'},file={statement,recoverableMaximumCents:'10000'};
const actor='Collector',createdAt='2026-11-21T16:00:00Z',req={...pin(2),action:'require_evidence_item',data:{itemId:pin(2).id,itemName:'Invoice',requirementReference:'Carrier letter'}};
const evidence={kind:'external_reference',reference:'Original invoice',sha256:null},proof={...pin(3),action:'record_completion_evidence',data:{itemId:req.id,evidence,note:null,completedDate:null}};
const attachment={itemId:req.id,itemName:'Invoice',requirementReference:'Carrier letter',requirement:pin(2),completion:pin(3),completedDate:null,note:null,evidence};
const line={code:'INV',description:'Installed roof',amountCents:'7000',evidenceItemIds:[req.id]};
const data={version:1,previous:null,reason:null,note:null,statement,maximumCents:'10000',totalRequestedCents:'7000',title:'Original',
  evidence:[attachment],requests:[line],pendingRequirements:[]},latest={...data,event:pin(4),actor,createdAt};
const candidate={itemId:req.id,status:'completed',completion:{event:pin(3)}},report={file,revision:4,sha256:pin(4).sha256,canPreparePacket:true,requestPackets:{count:1,latest}};
test('revision prefill references pinned evidence and rejects new receipts, excess amounts and unsupported lines',()=>{
  const form={...packetForm(latest,[candidate]),reason:'Updated'};
  assert.deepEqual(form.evidence,[req.id]);assert.equal(form.requests[0].amount,'70.00');
  assert.equal(packetCommand(report,form,[candidate]).requests[0].amountCents,'7000');
  const changed={...candidate,completion:{event:pin(10)}};
  assert.throws(()=>packetCommand(report,form,[changed]));
  assert.deepEqual(packetForm(latest,[changed]).requests[0].evidenceItemIds,[]);
  assert.throws(()=>packetCommand(report,{...form,requests:[{...form.requests[0],amount:'100.01'}]},[candidate]));
  assert.throws(()=>packetCommand(report,{...form,requests:[{...form.requests[0],evidenceItemIds:[]}]},[candidate]));
});
test('the exact original proof and statement are retained for any requested version',()=>{
  assert.ok(validPacket(latest,file));assert.ok(validPacketPage({items:[latest],nextBeforeVersion:null},null,file));
  const prepare={...pin(4),actor,createdAt,action:'prepare_packet',data};
  assert.ok(validPacketState(report.requestPackets,file,[req,proof,prepare]));
  assert.equal(validPacketState(report.requestPackets,file,[req,{...proof,data:{...proof.data,note:'Other'}},prepare]),false);
  assert.equal(validPacket({...latest,requests:[{...line,amountCents:'8000'}]},file),false);
});
test('independently compares exact edition amounts and prevents fabricated or omitted differences',()=>{
  const revised={...latest,version:2,event:pin(5),previous:pin(4),reason:'Correction',totalRequestedCents:'6150',requests:[{...line,amountCents:'6150'}]};
  const result={from:latest,to:revised,requestedDifferenceCents:'-850',changedRequests:[{code:'INV',status:'changed',before:line,after:revised.requests[0]}],changedEvidence:[],financialEffect:'none'};
  assert.ok(validPacketComparison(result,latest,revised,file));assert.equal(validPacketComparison({...result,requestedDifferenceCents:'850'},latest,revised,file),false);
  assert.equal(validPacketComparison({...result,changedRequests:[]},latest,revised,file),false);
});
