import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyEditionDecision} from '../src/lib/supplement-edition-review.mjs';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';

const edition={id:'e',revision:1,sha256:'a'.repeat(64),sourceSha256:'b'.repeat(64),actor:'preparer',claimId:'c',supplementId:'s',jobId:'j',branchId:'b'};
const d={id:'d',revision:1,previousSha256:null,supplementId:'s',claimId:'c',jobId:'j',branchId:'b',editionId:'e',editionRevision:1,editionSha256:edition.sha256,
  sourceSha256:edition.sourceSha256,preparedBy:'preparer',actor:'reviewer',decision:'return',reason:'Need documentation',createdAt:'2026-10-10T12:00:00Z'};
const event={...d,sha256:await handoffReportHash(d)};
test('review remains pinned to the original edition, source, actor and reason when superseded',async()=>{
  const old={...event,superseded:true};assert.equal(await verifyEditionDecision(old,edition),old);
  await assert.rejects(verifyEditionDecision({...event,reason:'Other reason'},edition));
  await assert.rejects(verifyEditionDecision(event,{...edition,sourceSha256:'c'.repeat(64)}));
});
test('a preparer cannot pass the independent reviewer check even with an internally consistent digest',async()=>{
  const self={...d,actor:edition.actor,decision:'approve'};
  await assert.rejects(verifyEditionDecision({...self,sha256:await handoffReportHash(self)},edition));
});
