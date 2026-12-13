import test from 'node:test';
import assert from 'node:assert/strict';
import {observedSignatureCommand,validCustomerDecision,validDecisionPage} from '../src/lib/amendment-decisions.mjs';

const sha='a'.repeat(64),digest='b'.repeat(64),signedSha='c'.repeat(64),receivedSha='d'.repeat(64);
const amendment={amendmentId:'am',base:{customerId:'owner'}};
const receipt={id:'receipt-a',amendmentId:'am',revision:1,sha256:receivedSha,editionId:'ed',editionRevision:1,editionSha256:sha,
  contentSha256:digest,recipientName:'Office',intendedSigner:'Ana M. Jones',presentedDate:'2026-11-17',channel:'in_person',sourceReference:'Office log',
  timeZone:'America/Chicago',actor:'office',createdAt:'2026-11-18T02:00:00Z',decisionStatus:'pending',financialEffect:'none'};
const current={...receipt,id:'receipt-b',revision:2,sha256:sha,recipientName:'Claims desk'};
const initial={revision:0,sha256:null,latest:null,decisionStatus:'pending',currentPresentation:current,items:[],nextBeforeRevision:null};
const evidence={kind:'job_document',documentId:'d',versionId:'signed-v1',sha256:signedSha};
test('ties a customer signature to the chosen presentation while preserving distinct original and signed files',()=>{
  const draft={basis:null,signerName:' ANA   M. Jones ',signedDate:'2026-11-18',evidence},now=Date.parse('2026-11-20T05:30:00Z');
  const cmd=observedSignatureCommand(initial,receipt,draft,now);
  assert.equal(cmd.presentationRevision,1);assert.equal(cmd.presentationSha256,receivedSha);assert.equal(cmd.contentSha256,digest);assert.deepEqual(cmd.evidence,evidence);
  for(const x of [{...receipt,intendedSigner:'Different signer'},{...receipt,editionSha256:receivedSha}])
    assert.throws(()=>observedSignatureCommand(initial,x,draft,now));
  for(const delta of [{signerName:'Counterparty'},{signedDate:'2026-11-16'},{signedDate:'2026-11-20'}])
    assert.throws(()=>observedSignatureCommand(initial,receipt,{...draft,...delta},now));
});
test('only independent verification marks the signed evidence accepted',()=>{
  const e={id:'record',amendmentId:'am',customerId:'owner',revision:1,sha256:sha,actor:'estimator',recordedBy:'estimator',createdAt:receipt.createdAt,
    action:'record_signature',decisionStatus:'awaiting_verification',presentation:{id:receipt.id,revision:1,sha256:receivedSha},
    edition:{id:'ed',revision:1,sha256:sha,contentSha256:digest},signerName:'Ana M. Jones',signedDate:'2026-11-18',evidence,reviewNote:null,financialEffect:'none'};
  const verified={...e,id:'verification',action:'verify_signature',decisionStatus:'signed',actor:'controller',reviewNote:'Matched the named signer.',revision:2,sha256:signedSha};
  assert.ok(validDecisionPage({...initial,revision:2,sha256:signedSha,decisionStatus:'signed',latest:verified,items:[verified,e]},amendment));
  for(const bad of [{...verified,actor:'estimator'},{...verified,reviewNote:''},{...verified,customerId:'elsewhere'},
    {...e,decisionStatus:'signed'}])assert.equal(validCustomerDecision(bad,amendment),false);
  assert.equal(validCustomerDecision({...verified,action:'return_signature',decisionStatus:'pending'},amendment),true);
});
