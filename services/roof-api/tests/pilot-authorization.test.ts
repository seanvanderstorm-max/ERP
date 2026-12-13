import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {warehouse} from './helpers/warehouse.js';
import {testScannerAssessment} from './helpers/approved-pilot.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {pilotAuthorizationSummary,recordPilotAuthorization,PILOT_AUTHORIZATION_TTL_MS} from '../src/company-start/pilot-authorization.js';
import {pilotCommand} from '../src/company-start/pilot-decisions.js';
import type {PilotAuthorizationChecklist} from '../src/company-start/pilot-authorization.js';
import {withScope} from '../src/db/scope.js';

const completeChecklist=():PilotAuthorizationChecklist=>({
  pilot_scope:{approved:true,evidenceRef:'private/scope-approval-1'},
  accounting_authority:{approved:true,evidenceRef:'private/accounting-authority-1'},
  operating_policies:{approved:true,evidenceRef:'private/operating-policy-1'},
  scanner_qualification:{approved:true,evidenceRef:'private/real-engine-qualification-1'}
});
test('company-data pilot use remains blocked until the exact scoped approval is independently accepted',async()=>{
  const f=await warehouse();
  try{
    let status=await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment());
    assert.equal(status.status,'blocked');assert.equal(status.authorized,false);
    await assert.rejects(pilotCommand(f.pool,f.admin,branchAId,{action:'prepare',area:'finance',revision:0,requestId:randomUUID(),
      mode:'company',evidence:'Synthetic company-mode attempt',note:'Must remain blocked.'},testScannerAssessment()),{code:'PILOT_COMPANY_AUTHORIZATION_REQUIRED'});
    await assert.rejects(pilotCommand(f.pool,f.admin,branchAId,{action:'prepare',area:'finance',revision:0,requestId:randomUUID(),
      mode:'rehearsal',evidence:'Synthetic rehearsal-mode attempt',note:'The label cannot bypass the company data gate.'},testScannerAssessment()),
      {code:'PILOT_COMPANY_AUTHORIZATION_REQUIRED'});

    const incomplete=completeChecklist();incomplete.accounting_authority={approved:false,evidenceRef:''};
    const prepared=await recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist:incomplete,note:'Synthetic incomplete authorization.'},testScannerAssessment());
    await assert.rejects(recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Same person cannot approve.'},testScannerAssessment()),
      {code:'PILOT_AUTHORIZATION_REVIEWER_MUST_DIFFER'});
    await assert.rejects(recordPilotAuthorization(f.pool,f.reviewer,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Incomplete approvals.'},testScannerAssessment()),
      {code:'PILOT_AUTHORIZATION_INCOMPLETE'});
    status=await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment());
    assert.equal(status.authorized,false,'Preparing or reviewing an incomplete checklist must never open company-data access');
  }finally{await f.close();}
});

test('company-data approval requires an available scanner at preparation and review, and is tenant/branch scoped',async()=>{
  const f=await warehouse();
  try{
    const checklist=completeChecklist();
    const unavailable=await recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist,note:'Synthetic scanner-unavailable preparation.'},testScannerAssessment('unconfigured'));
    await assert.rejects(recordPilotAuthorization(f.pool,f.reviewer,branchAId,{action:'review',revision:unavailable.revision,
      requestId:randomUUID(),preparedSha256:unavailable.sha256,decision:'approved',note:'Scanner must be qualified.'},testScannerAssessment()),
      {code:'PILOT_SCANNER_UNAVAILABLE'});

    const prepared=await recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:unavailable.revision,
      requestId:randomUUID(),checklist,note:'Synthetic owner, accounting and operations approvals.'},testScannerAssessment());
    await assert.rejects(recordPilotAuthorization(f.pool,f.reviewer,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Scanner changed after preparation.'},
      testScannerAssessment('available','b'.repeat(64))),{code:'PILOT_SCANNER_CHANGED'},
      'A different healthy scanner cannot approve the prepared scanner identity.');
    const approval=await recordPilotAuthorization(f.pool,f.reviewer,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Synthetic independent company-data review.'},testScannerAssessment());
    assert.equal(approval.facts.companyDataUseAuthorized,true);
    assert.equal(approval.facts.scannerIdentitySha256,'a'.repeat(64));
    assert.equal((await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment())).authorized,true);
    assert.equal((await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment('available','b'.repeat(64)))).authorized,false,
      'Replacing the qualified scanner invalidates an existing approval even when the replacement is healthy.');
    assert.equal((await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment('unavailable'))).authorized,false,
      'A scanner outage must close the runtime authorization check');
    await assert.rejects(pilotAuthorizationSummary(f.pool,f.admin,branchBId,testScannerAssessment()),{code:'FORBIDDEN'},
      'A different tenant and branch cannot inherit the authorization');

    const pilot=await pilotCommand(f.pool,f.admin,branchAId,{action:'prepare',area:'finance',revision:0,requestId:randomUUID(),
      mode:'company',evidence:'Synthetic company pilot evidence',note:'Synthetic-only proof of the approved pathway.'},testScannerAssessment());
    assert.equal(pilot.facts.mode,'company');
    const before=(await f.db.owner.query('SELECT grants,membership_revision FROM roof_ops.identity_member WHERE id=$1',[f.reviewer.subject])).rows[0];
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'finance:review') WHERE id=$1",[f.reviewer.subject]);
    let after=(await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment()));
    assert.equal(after.authorized,false,'Removing a reviewer grant invalidates a prior company-data approval');
    await assert.rejects(pilotCommand(f.pool,f.admin,branchAId,{action:'prepare',area:'finance',revision:1,requestId:randomUUID(),
      mode:'company',evidence:'Synthetic stale-approval attempt',note:'Must require reapproval.'},testScannerAssessment()),{code:'PILOT_COMPANY_AUTHORIZATION_REQUIRED'});
    await f.db.owner.query('UPDATE roof_ops.identity_member SET grants=$2::text[] WHERE id=$1',[f.reviewer.subject,before.grants]);
    const revisionAfter=(await f.db.owner.query('SELECT membership_revision FROM roof_ops.identity_member WHERE id=$1',[f.reviewer.subject])).rows[0].membership_revision;
    assert.ok(BigInt(revisionAfter)>BigInt(before.membership_revision),'Membership restoration must still require a fresh approval');
    after=await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment());
    assert.equal(after.authorized,false,'Restoring identical grants must not revive the old approval');
    const rePrepared=await recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:approval.revision,
      requestId:randomUUID(),checklist,note:'Synthetic approval renewed after reviewer assignment changed.'},testScannerAssessment());
    const reApproved=await recordPilotAuthorization(f.pool,f.reviewer,branchAId,{action:'review',revision:rePrepared.revision,
      requestId:randomUUID(),preparedSha256:rePrepared.sha256,decision:'approved',note:'Synthetic fresh reviewer approval.'},testScannerAssessment());
    assert.equal((await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment())).authorized,true);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET provider_subject=provider_subject||'-rebound' WHERE id=$1",[f.reviewer.subject]);
    assert.equal((await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment())).authorized,false,
      'A provider identity reassignment must invalidate the prior approval');
    assert.ok(reApproved.revision>approval.revision);
    await assert.rejects(withScope(f.pool,f.admin,c=>c.query('DELETE FROM roof_ops.company_start_event')),/permission denied/i,
      'Runtime operators may append authorization evidence but cannot rewrite the history');
  }finally{await f.close();}
});

test('runtime scanner checks do not replace independent real-engine qualification',async()=>{
  const f=await warehouse();
  try{
    const status=await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment());
    assert.equal(status.scannerRuntimeVerified,true);
    assert.equal(status.realEngineQualificationRequired,true);
    const checklist=completeChecklist();checklist.scanner_qualification={approved:false,evidenceRef:''};
    const prepared=await recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist,note:'Synthetic scanner review intentionally incomplete.'},testScannerAssessment());
    await assert.rejects(recordPilotAuthorization(f.pool,f.reviewer,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Runtime checks alone are insufficient.'},testScannerAssessment()),
      {code:'PILOT_AUTHORIZATION_INCOMPLETE'});
    const missing={...completeChecklist()};delete (missing as Partial<PilotAuthorizationChecklist>).scanner_qualification;
    await assert.rejects(recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:prepared.revision,requestId:randomUUID(),
      checklist:missing,note:'The real-engine qualification item is mandatory.'},testScannerAssessment()),{code:'INVALID_REQUEST'});
    assert.equal((await pilotAuthorizationSummary(f.pool,f.admin,branchAId,testScannerAssessment())).authorized,false);
  }finally{await f.close();}
});

test('company-data pilot authorization expires after the independent review window',async()=>{
  const f=await warehouse();
  try{
    const scanner=testScannerAssessment(),checklist=completeChecklist();
    const prepared=await recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist,note:'Synthetic preparation for the review-expiry test.'},scanner);
    const approval=await recordPilotAuthorization(f.pool,f.reviewer,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Synthetic independent review.'},scanner);
    const expiresAt=Date.parse(String(approval.at))+PILOT_AUTHORIZATION_TTL_MS;
    const beforeExpiry=await pilotAuthorizationSummary(f.pool,f.admin,branchAId,scanner,expiresAt-1);
    assert.equal(beforeExpiry.authorized,true);
    assert.equal(beforeExpiry.authorizationExpired,false);
    assert.equal(beforeExpiry.authorizationExpiresAt,new Date(expiresAt).toISOString());
    const atExpiry=await pilotAuthorizationSummary(f.pool,f.admin,branchAId,scanner,expiresAt);
    assert.equal(atExpiry.authorized,false,'An approval cannot be used at or after its expiry instant.');
    assert.equal(atExpiry.authorizationExpired,true);
    await assert.rejects(pilotCommand(f.pool,f.admin,branchAId,{action:'prepare',area:'finance',revision:0,requestId:randomUUID(),
      mode:'company',evidence:'Synthetic expired-approval attempt',note:'Must be reviewed again.'},scanner,expiresAt),
      {code:'PILOT_COMPANY_AUTHORIZATION_REQUIRED'});
  }finally{await f.close();}
});

test('authorization commands reject malformed fields, stale revisions and members without finance authority',async()=>{
  const f=await warehouse();
  try{
    await assert.rejects(recordPilotAuthorization(f.pool,f.counter,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist:completeChecklist(),note:'No finance access.'},testScannerAssessment()),{code:'FORBIDDEN'});
    await assert.rejects(recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist:{...completeChecklist(),extra:{approved:true,evidenceRef:'x'}},note:'Unexpected checklist field.'},testScannerAssessment()),
      {code:'INVALID_REQUEST'});
    const prepared=await recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist:completeChecklist(),note:'Synthetic authorization preparation.'},testScannerAssessment());
    await assert.rejects(recordPilotAuthorization(f.pool,f.admin,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist:completeChecklist(),note:'Stale preparation.'},testScannerAssessment()),{code:'REVISION_CONFLICT'});
    await assert.rejects(withScope(f.pool,f.admin,c=>c.query('UPDATE roof_ops.company_start_event SET facts=facts WHERE branch_id=$1',[branchAId])),
      /permission denied/i);
    await assert.rejects(f.db.owner.query('UPDATE roof_ops.identity_member SET membership_revision=membership_revision+1 WHERE id=$1',[f.admin.subject]),
      {code:'42501'},'Membership revisions must be advanced only by the database trigger');
    assert.equal(prepared.revision,1);
  }finally{await f.close();}
});

