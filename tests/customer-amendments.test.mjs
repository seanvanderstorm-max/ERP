import test from 'node:test';
import assert from 'node:assert/strict';
import {amendDraftCommand,recordBaseCommand,validAmendment,validAmendmentBase} from '../src/lib/customer-amendments.mjs';

const sha='a'.repeat(64),b='b'.repeat(64),job={id:'job',customerId:'customer'},claim={id:'claim',jobId:'job'};
const draft={contractReference:' Base-2026 ',convertedJobReference:'WO-0002',signer:'A. Owner',amount:'12500.08',signedDate:'2026-11-19',
  evidence:{kind:'job_document',documentId:'doc',versionId:'first-version',sha256:sha}};
const base={...draft,id:'base',revision:2,sha256:sha,customerId:job.customerId,jobId:job.id,status:'verified',provenance:'observed_external_signature',
  contractReference:'Base-2026',recordedBy:'estimator',actor:'controller',reviewNote:'Checked signed original.',originalAmountCents:'1250008',customerName:'Owner'};
const edition={id:'edition',revision:3,sha256:b,sourceSha256:sha,supplementId:'supp',title:'Roof supplement',requestedCents:'9000'};
test('a manual job can use a precisely identified signed document or an external source digest',()=>{
  const cmd=recordBaseCommand({job,base:null},draft,'2026-11-21');
  assert.equal(cmd.expectedRevision,0);assert.equal(cmd.originalAmountCents,'1250008');assert.equal(cmd.contractReference,'Base-2026');
  assert.deepEqual(cmd.evidence,draft.evidence);
  const ext={...draft,evidence:{kind:'external_reference',reference:' Source file A ',sha256:b.toUpperCase()}};
  assert.equal(recordBaseCommand({job,base},ext,'2026-11-21').evidence.sha256,b);
  assert.throws(()=>recordBaseCommand({job,base:null},{...draft,signedDate:'2026-11-22'},'2026-11-21'));
  assert.throws(()=>recordBaseCommand({job,base:null},{...ext,evidence:{...ext.evidence,sha256:'wrong'}},'2026-11-21'));
});
test('a draft binds independently verified customer, job, original evidence version and exact saved edition',()=>{
  const terms={title:'Roof deck amendment',description:'Replace decking.'};
  const e={id:'a',amendmentId:'a',revision:1,sha256:b,status:'draft',claimId:'claim',jobId:'job',...terms,base,supplementEdition:edition,financialEffect:'none'};
  assert.ok(validAmendment(e,claim,'customer'));
  assert.ok(!validAmendment(e,claim,'other-customer'));
  assert.deepEqual(amendDraftCommand(base,edition,terms),{...terms,baseRevision:2,baseSha256:sha,supplementId:'supp',editionRevision:3,editionSha256:b});
  for(const patch of [{status:'recorded'},{actor:'estimator'},{provenance:'synthetic_conversion'},{jobId:'other-job'}])
    assert.equal(validAmendment({...e,base:{...base,...patch}},claim,'customer'),false);
  assert.equal(validAmendmentBase({...base,status:'returned'},job.id,'customer'),true);
});
