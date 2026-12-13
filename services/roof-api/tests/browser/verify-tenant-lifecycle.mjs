import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import path from 'node:path';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';
import {transitionTenantLifecycle} from '../../dist/src/db/tenant-lifecycle.js';
import {recordTenantActivationReadiness} from '../../dist/src/db/tenant-activation-readiness.js';
import {pilotAuthorizationSummary,recordPilotAuthorization} from '../../dist/src/company-start/pilot-authorization.js';
import {pilotCommand} from '../../dist/src/company-start/pilot-decisions.js';
import {recordStart} from '../../dist/src/company-start/journal.js';
import {withScope} from '../../dist/src/db/scope.js';
import {approveControlOperatorKeyRotation,enrollControlOperator,revokeControlOperator,requestControlOperatorKeyRotation,signControlOperatorRequest,
  signControlOperatorEnrollment,signControlOperatorEnrollmentApproval,signControlOperatorRecoveryProof,
  signControlOperatorRotationProof,verifyControlOperatorRequest,withVerifiedControlOperator} from '../../dist/src/db/control-operator-auth.js';
import {bootstrapCompany} from '../../dist/scripts/bootstrap-company.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase2a_synthetic')throw Error('Use the marked synthetic browser database.');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase();let app,issuer,browser,listener;
const web=await mkdtemp(path.join(tmpdir(),'roofus-tenant-lifecycle-'));
const phase=process.argv[2]??'P11C',progress=message=>console.log(phase+' check: '+message);
const canonicalJsonForTest=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(canonicalJsonForTest).join(',')+']':'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonicalJsonForTest(value[key])).join(',')+'}';
let scannerState='clean',scannerCalls=0,scannerIdentity='a'.repeat(64);
const browserScanner=phase==='P12M'||phase==='P12N'||phase==='P12O'||phase==='P12R'||phase==='P12S'||phase==='P12T'||phase==='P12U'||phase==='P12V'||phase==='P12W'||phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')?{name:'synthetic-browser-scanner',get qualificationIdentity(){return scannerIdentity;},scan:async()=>{scannerCalls++;return scannerState;}}:undefined;
const browserScannerAssessment=()=>({status:scannerState==='clean'?'available':'unavailable',identity:scannerState==='clean'?scannerIdentity:null});
try{
  progress('preparing synthetic database');
  issuer=await testIssuer();
  listener=createServer();await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=listener.address().port,origin='http://127.0.0.1:'+port;
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  await cp(path.resolve('../../dist'),web,{recursive:true});
  app=createApp({pool:db.pool,identity,documents:browserScanner?{scanner:browserScanner}:{}});await registerWeb(app,web);
  await new Promise((resolve,reject)=>listener.close(err=>err?reject(err):resolve()));listener=null;
  await app.listen({host:'127.0.0.1',port});
  const subject='tenant-lifecycle-'+phase;
  const membership=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
    branchIds:[branchAId,branchA2Id],grants:[...operatingGrants,...optionalOperatingGrants,'documents:read'],operator:'tenant-lifecycle',reason:'Synthetic signed-in tenant lifecycle test'});
  issuer.control.subject=subject;
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const context=await browser.newContext({timezoneId:'America/Chicago'});if(phase==='P12AA')await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});const page=await context.newPage();page.setDefaultTimeout(20000);if(phase==='P12AB')await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new DOMException('Synthetic clipboard denial.','NotAllowedError');}}}));
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
  assert.equal((await page.request.get(origin+'/auth/session')).status(),200);

  progress('checking company-data authorization gate');
  const pilotSession=await (await page.request.get(origin+'/auth/session')).json();
  const authorizationUrl='/v1/company-start/'+branchAId+'/pilot-authorization';
  const blockedAuthorization=await page.request.get(origin+authorizationUrl);
  assert.equal(blockedAuthorization.status(),200,'An authorized finance member can see the scoped readiness state.');
  const blockedState=await blockedAuthorization.json();
  assert.equal(blockedState.authorized,false,'No business approval should be inferred for a synthetic tenant.');
  assert.equal(blockedState.scannerStatus,phase==='P12M'||phase==='P12N'||phase==='P12O'||phase==='P12R'||phase==='P12S'||phase==='P12T'||phase==='P12U'||phase==='P12V'||phase==='P12W'||phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')?'available':'unconfigured','Scanner state must reflect the configured synthetic adapter.');
  if(phase==='P12O'){
    assert.equal(blockedState.scannerRuntimeVerified,true,'The synthetic scanner has runtime checks but no assumed production qualification.');
    assert.equal(blockedState.realEngineQualificationRequired,true,'Real-engine qualification must remain a separate review.');
  }
  if(phase==='P12M'){
    progress('checking scanner loss against an otherwise approved company pilot');
    const reviewerMembership=await provisionMembership(db.owner,{issuer:issuer.url,subject:'pilot-fresh-scanner-reviewer-'+phase,
      tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants],
      operator:'pilot-fresh-scanner',reason:'Synthetic independent scanner-gate reviewer'});
    const preparerCtx={...tenantAWriter,subject:membership.id,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants,...optionalOperatingGrants]};
    const reviewerCtx={...tenantAWriter,subject:reviewerMembership.id,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants]};
    const checklist={pilot_scope:{approved:true,evidenceRef:'synthetic/pilot-scope'},
      accounting_authority:{approved:true,evidenceRef:'synthetic/accounting-authority'},
      operating_policies:{approved:true,evidenceRef:'synthetic/operating-policies'},
      scanner_qualification:{approved:true,evidenceRef:'synthetic/real-engine-qualification'}};
    const prepared=await recordPilotAuthorization(db.pool,preparerCtx,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist,note:'Synthetic browser company-data authorization.'},browserScannerAssessment());
    await recordPilotAuthorization(db.pool,reviewerCtx,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Synthetic independent browser review.'},browserScannerAssessment());
    const approvedState=await (await page.request.get(origin+authorizationUrl)).json();
    assert.equal(approvedState.authorized,true,'Synthetic two-person approval should be valid while the scanner is healthy.');
    const checksBeforeLoss=scannerCalls;scannerState='quarantined';
    const afterLossResponse=await page.request.get(origin+authorizationUrl);
    const afterLoss=await afterLossResponse.json();
    assert.equal(afterLoss.authorized,false,'A fresh scanner failure must immediately close an otherwise approved pilot.');
    assert.equal(afterLoss.scannerStatus,'unavailable');assert.ok(scannerCalls>checksBeforeLoss,'Pilot readiness must perform a fresh scanner check.');
    const cachedAfterLoss=await (await page.request.get(origin+'/v1/documents/scanning-availability')).json();
    assert.equal(cachedAfterLoss.status,'unavailable','The fresh scanner failure must replace the cached healthy status.');
    const blockedByOutage=await page.request.post(origin+'/v1/company-start/'+branchAId+'/pilot',{data:{action:'prepare',area:'finance',
      revision:0,requestId:randomUUID(),mode:'company',evidence:'Synthetic scanner outage check',note:'Must stay closed during outage.'},
      headers:{origin,'x-csrf-token':pilotSession.csrfToken,'idempotency-key':randomUUID()}});
    assert.equal(blockedByOutage.status(),409,'Company-data pilot use must recheck scanner availability at the command boundary.');
    assert.equal((await blockedByOutage.json()).error,'PILOT_COMPANY_AUTHORIZATION_REQUIRED');
    progress('verified stale healthy scanner cache cannot authorize company-data use');
  }
  if(phase==='P12N'){
    progress('binding company-data authorization to the active scanner qualification');
    const reviewerMembership=await provisionMembership(db.owner,{issuer:issuer.url,subject:'pilot-scanner-identity-reviewer-'+phase,
      tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants],
      operator:'pilot-scanner-identity',reason:'Synthetic independent scanner-identity reviewer'});
    const preparerCtx={...tenantAWriter,subject:membership.id,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants,...optionalOperatingGrants]};
    const reviewerCtx={...tenantAWriter,subject:reviewerMembership.id,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants]};
    const checklist={pilot_scope:{approved:true,evidenceRef:'synthetic/pilot-scope'},
      accounting_authority:{approved:true,evidenceRef:'synthetic/accounting-authority'},
      operating_policies:{approved:true,evidenceRef:'synthetic/operating-policies'},
      scanner_qualification:{approved:true,evidenceRef:'synthetic/real-engine-qualification'}};
    const prepared=await recordPilotAuthorization(db.pool,preparerCtx,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist,note:'Synthetic browser company-data authorization.'},browserScannerAssessment());
    await recordPilotAuthorization(db.pool,reviewerCtx,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Synthetic independent browser review.'},browserScannerAssessment());
    const approvedState=await (await page.request.get(origin+authorizationUrl)).json();
    assert.equal(approvedState.authorized,true,'The approval should be valid for the scanner identity reviewed.');
    scannerIdentity='b'.repeat(64);
    const replaced=await (await page.request.get(origin+authorizationUrl)).json();
    assert.equal(replaced.scannerStatus,'available','The replacement scanner still passes health checks.');
    assert.equal(replaced.authorized,false,'A different scanner identity must not inherit a prior approval.');
    assert.notEqual(replaced.scannerIdentitySha256,approvedState.scannerIdentitySha256);
    const blockedByReplacement=await page.request.post(origin+'/v1/company-start/'+branchAId+'/pilot',{data:{action:'prepare',area:'finance',
      revision:0,requestId:randomUUID(),mode:'company',evidence:'Synthetic replacement scanner check',note:'Must be reapproved for the replacement.'},
      headers:{origin,'x-csrf-token':pilotSession.csrfToken,'idempotency-key':randomUUID()}});
    assert.equal(blockedByReplacement.status(),409,'A healthy replacement scanner must still require independent authorization.');
    assert.equal((await blockedByReplacement.json()).error,'PILOT_COMPANY_AUTHORIZATION_REQUIRED');
    progress('verified a healthy replacement scanner cannot inherit prior company-data approval');
  }
  await page.getByText('First operating week',{exact:true}).click();
  await page.getByText('Company data authorization',{exact:true}).click();
  await page.getByText('Blocked · company records cannot be used in the pilot yet',{exact:true}).waitFor();
  if(phase==='P12O'){
    await page.getByText('Independent real-engine scanner qualification and monitoring',{exact:true}).waitFor();
    await page.getByText('Available; runtime checks passed',{exact:false}).waitFor();
  }
  await page.getByRole('button',{name:'Prepare authorization for review',exact:true}).waitFor();
  const companyPilot=await page.request.post(origin+'/v1/company-start/'+branchAId+'/pilot',{data:{action:'prepare',area:'finance',
    revision:0,requestId:randomUUID(),mode:'company',evidence:'Synthetic browser gate attempt',note:'Must remain blocked before approvals.'},
    headers:{origin,'x-csrf-token':pilotSession.csrfToken,'idempotency-key':randomUUID()}});
  assert.equal(companyPilot.status(),409,'Company-mode pilot evidence is blocked until business approvals and scanner readiness are established.');
  assert.equal((await companyPilot.json()).error,'PILOT_COMPANY_AUTHORIZATION_REQUIRED');
  progress('verified company records remain blocked without scoped approvals and a qualified scanner');

  if(phase==='P12P'||phase==='P12Q'||phase==='P12R'||phase==='P12S'||phase==='P12T'||phase==='P12U'||phase==='P12V'||phase==='P12W'||phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
    progress('checking independent reviewer visibility without preparation permission');
    const preparerSubject='pilot-review-visibility-preparer-'+phase;
    const reviewerSubject='pilot-review-visibility-reviewer-'+phase;
    const preparerGrants=operatingGrants.filter(grant=>grant!=='finance:review');
    const reviewerGrants=operatingGrants.filter(grant=>grant!=='finance:write');
    const preparerMembership=await provisionMembership(db.owner,{issuer:issuer.url,subject:preparerSubject,
      tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],
      grants:preparerGrants,operator:'pilot-review-visibility',reason:'Synthetic authorization preparer'});
    const reviewerMembership=await provisionMembership(db.owner,{issuer:issuer.url,subject:reviewerSubject,
      tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],
      grants:reviewerGrants,operator:'pilot-review-visibility',reason:'Synthetic reviewer without preparation access'});
    const preparerCtx={...tenantAWriter,subject:preparerMembership.id,branchIds:[branchAId,branchA2Id],grants:preparerGrants};
    const reviewerCtx={...tenantAWriter,subject:reviewerMembership.id,branchIds:[branchAId,branchA2Id],grants:reviewerGrants};
    const checklist={pilot_scope:{approved:true,evidenceRef:'synthetic/pilot-scope-evidence'},
      accounting_authority:{approved:true,evidenceRef:'synthetic/accounting-authority-evidence'},
      operating_policies:{approved:true,evidenceRef:'synthetic/operating-policy-evidence'},
      scanner_qualification:{approved:true,evidenceRef:'synthetic/real-engine-qualification-evidence'}};
    const visibilityPrepared=await recordPilotAuthorization(db.pool,preparerCtx,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist,note:'Synthetic prepared scope for independent reviewer visibility.'},browserScannerAssessment());
    issuer.control.subject=reviewerSubject;
    await context.clearCookies();await page.goto(origin+'/workspace');
    await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
    await page.getByText('First operating week',{exact:true}).click();
    await page.getByText('Company data authorization',{exact:true}).click();
    const reviewSummary=page.getByRole('region',{name:'Prepared checklist for independent review'});
    await reviewSummary.getByText('Prepared scope and evidence for independent review',{exact:true}).waitFor();
    await reviewSummary.getByText('Evidence reference · synthetic/real-engine-qualification-evidence',{exact:true}).waitFor();
    assert.equal(await reviewSummary.locator('input').count(),0,'A reviewer without finance:write must see read-only prepared evidence.');
    const decisionButton=page.getByRole('button',{name:'Record independent decision',exact:true});
    await decisionButton.waitFor();
    if(phase==='P12S'){
      await page.getByText('Latest decision · prepared · Edition 1 · prepared by a different authorized member',{exact:true}).waitFor();
      const approved=await recordPilotAuthorization(db.pool,reviewerCtx,branchAId,{action:'review',revision:visibilityPrepared.revision,
        requestId:randomUUID(),preparedSha256:visibilityPrepared.sha256,decision:'approved',note:'Synthetic review for actor attribution.'},browserScannerAssessment());
      assert.equal(approved.facts.preparedBy,preparerMembership.id);
      await page.reload();await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
      await page.getByText('First operating week',{exact:true}).click();
      await page.getByText('Company data authorization',{exact:true}).click();
      await page.getByText('Latest decision · approved · Edition 2 · prepared by a different authorized member · reviewed by you',{exact:true}).waitFor();
      progress('verified the preparer and reviewer are attributed separately in both pending and approved states');
    }else if(phase==='P12Q'){
      const decisionField=page.getByLabel('Decision');
      assert.equal(await decisionField.inputValue(),'','A new prepared edition must not default to company-data approval.');
      await page.getByLabel('Review note').fill('Synthetic reviewer explicitly defers this edition.');
      assert.equal(await decisionButton.isDisabled(),true,'A review note alone cannot submit an implicit approval.');
      await decisionField.selectOption('deferred');
      assert.equal(await decisionButton.isDisabled(),false,'The reviewer must explicitly choose a recorded decision.');
      const current=await (await page.request.get(origin+authorizationUrl)).json();
      assert.equal(current.authorized,false,'Choosing a decision without submitting it cannot activate the company pilot.');
      assert.equal(current.event.facts.status,'prepared');
      progress('verified a deliberate decision is required and no approval is submitted by default');
    }else if(phase==='P12R'){
      const approved=await recordPilotAuthorization(db.pool,reviewerCtx,branchAId,{action:'review',revision:visibilityPrepared.revision,
        requestId:randomUUID(),preparedSha256:visibilityPrepared.sha256,decision:'approved',note:'Synthetic review for expiry display.'},browserScannerAssessment());
      const approvedState=await pilotAuthorizationSummary(db.pool,preparerCtx,branchAId,browserScannerAssessment());
      assert.equal(approved.facts.authorizationPolicy,'company-pilot-review-30d-v1');
      assert.equal(approvedState.authorized,true);
      assert.ok(approvedState.authorizationExpiresAt);
      await page.reload();await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
      await page.getByText('First operating week',{exact:true}).click();
      await page.getByText('Company data authorization',{exact:true}).click();
      await page.getByText('Company-data approval expires 30 days after independent review. Renewal requires a fresh preparation and second-person decision.',{exact:true}).waitFor();
      await page.getByText('Company and rehearsal pilot preparations may use company records only while this scoped approval remains current.',{exact:true}).waitFor();
      await page.locator('details.pilot-authorization time').waitFor();
      progress('verified the approved state displays its 30-day renewal deadline');
    }else if(phase==='P12T'||phase==='P12U'||phase==='P12V'||phase==='P12W'||phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
      const authorization=await recordPilotAuthorization(db.pool,reviewerCtx,branchAId,{action:'review',revision:visibilityPrepared.revision,
        requestId:randomUUID(),preparedSha256:visibilityPrepared.sha256,decision:'approved',note:'Synthetic approval for business-area attribution.'},browserScannerAssessment());
      assert.equal((await pilotAuthorizationSummary(db.pool,preparerCtx,branchAId,browserScannerAssessment())).authorized,true);
      if(phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU'))await withScope(db.pool,preparerCtx,async c=>{for(let revision=0;revision<25;revision++)await recordStart(c,preparerCtx,branchAId,'pilot_finance',revision,randomUUID(),{
        area:'finance',status:'prepared',mode:'rehearsal',evidence:'Synthetic pagination fixture '+(revision+1),note:'No company records.',items:[]});});
      const pilotBaseRevision=phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')?25:0;
      const pilotPrepared=await pilotCommand(db.pool,preparerCtx,branchAId,{action:'prepare',area:'finance',revision:pilotBaseRevision,requestId:randomUUID(),
        mode:'rehearsal',evidence:'Synthetic finance rehearsal',note:'Synthetic preparation for decision attribution.'},browserScannerAssessment());
      assert.equal(pilotPrepared.facts.status,'prepared');
      await page.reload();await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
      await page.getByText('First operating week',{exact:true}).click();
      await page.getByText('Business area pilot decisions',{exact:true}).click();
      await page.getByLabel('Business area').selectOption('finance');
      await page.getByText(`Decision · prepared · rehearsal evidence · Edition ${pilotBaseRevision+1} · prepared by a different authorized member`,{exact:true}).waitFor();
      const pilotReviewed=await pilotCommand(db.pool,reviewerCtx,branchAId,{action:'review',area:'finance',revision:pilotPrepared.revision,
        requestId:randomUUID(),preparedSha256:pilotPrepared.sha256,decision:'deferred',note:'Synthetic review for decision attribution.'},browserScannerAssessment());
      assert.equal(pilotReviewed.facts.status,'deferred');
      await page.reload();await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
      await page.getByText('First operating week',{exact:true}).click();
      await page.getByText('Business area pilot decisions',{exact:true}).click();
      await page.getByLabel('Business area').selectOption('finance');
      const currentDecision=page.getByText(new RegExp('^Decision · deferred · rehearsal evidence · Edition '+pilotReviewed.revision+' · '));
      await currentDecision.waitFor();
      const deferredSummary=await currentDecision.innerText();
      const attribution=deferredSummary.match(new RegExp('^Decision · deferred · rehearsal evidence · Edition '+pilotReviewed.revision+' · (prepared by .+) · (reviewed by .+)$'));
      assert.ok(attribution,'Current pilot decision must keep separate preparer and reviewer labels.');
      await page.getByText(deferredSummary,{exact:true}).waitFor();
      if(phase==='P12U'||phase==='P12V'||phase==='P12W'||phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
        await page.getByText('Reviewer rationale · Synthetic review for decision attribution.',{exact:true}).waitFor();
        if(phase==='P12V'||phase==='P12W'||phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
          const verifyHistoryValidation=['P12CQ','P12CS','P12CT','P12CU'].includes(phase);
          const corruptHistoryResponse=async route=>{const url=new URL(route.request().url());if(url.pathname.endsWith('/pilot/history')&&!url.searchParams.has('beforeRevision')){const response=await route.fetch(),body=await response.json();assert.equal(response.status(),200,'The synthetic history response must be available before corruption.');assert.ok(body.items?.length,'The synthetic history must contain an entry to validate.');if(phase==='P12CQ')body.items[0].at='not-a-canonical-UTC-timestamp';else if(phase==='P12CT')body.items[0].actor='';else body.items[0].facts.reviewNote={syntheticMalformed:true};await route.fulfill({status:response.status(),headers:{'content-type':'application/json'},body:JSON.stringify(body)});}else await route.continue();};
          if(verifyHistoryValidation)await page.route('**/*',corruptHistoryResponse);
          const malformedHistoryResponse=verifyHistoryValidation?page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/pilot/history')):null;
          await page.getByRole('button',{name:'View pilot decision history',exact:true}).click();
          const history=page.getByLabel('Pilot decision history');
          if(verifyHistoryValidation){const observed=await (await malformedHistoryResponse).json();if(phase==='P12CQ')assert.equal(observed.items?.[0]?.at,'not-a-canonical-UTC-timestamp','The browser must receive the deliberately malformed timestamp.');else if(phase==='P12CT')assert.equal(observed.items?.[0]?.actor,'','The browser must receive the deliberately empty journal actor.');else assert.deepEqual(observed.items?.[0]?.facts?.reviewNote,{syntheticMalformed:true},'The browser must receive the deliberately malformed decision detail.');const malformedHistoryAlert=page.getByRole('alert');await malformedHistoryAlert.waitFor();assert.match(await malformedHistoryAlert.innerText(),phase==='P12CQ'?/^Pilot history contains an invalid UTC timestamp\./:phase==='P12CT'?/^Pilot history contains an event without an attributable operator\./:/^Pilot history contains decision details that cannot be displayed safely\./,'Malformed history data must produce an accessible, actionable error.');assert.equal(await history.count(),0,'The malformed history page must be rejected before any decision details render.');await page.unroute('**/*',corruptHistoryResponse);await page.getByRole('button',{name:'Retry pilot decision history',exact:true}).click();}
          const preparedSummary=`Decision · prepared · rehearsal evidence · Edition ${pilotPrepared.revision} · ${attribution[1]}`;
          await history.getByText(deferredSummary,{exact:true}).waitFor();
          await history.getByText(preparedSummary,{exact:true}).waitFor();
          await history.getByText(deferredSummary,{exact:true}).click();
          await history.getByText('Reviewer rationale · Synthetic review for decision attribution.',{exact:true}).waitFor();
          if(phase==='P12W'||phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
            await history.locator('code').filter({hasText:pilotReviewed.sha256}).waitFor();
            if(phase==='P12W')progress('verified the historical journal checksum matches the independently recorded event');
          }
          if(phase==='P12X'||phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
            await history.getByText('25 decision editions loaded. Earlier editions are available.',{exact:true}).waitFor();
            const firstPage=history.locator(':scope > details');assert.equal(await firstPage.count(),25);
            if((phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
              await history.getByText('Export includes only the loaded entries. Load earlier decisions first for a complete history handoff.',{exact:true}).waitFor();
              const readExport=async()=>{const ready=page.waitForEvent('download');await history.getByRole('button',{name:'Download loaded pilot history',exact:true}).click();const download=await ready;
                assert.match(download.suggestedFilename(),/^roofus-finance-pilot-history-\d{4}-\d{2}-\d{2}\.json$/);const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);return JSON.parse(Buffer.concat(chunks).toString('utf8'));};
              if(['P12CO','P12CP','P12CQ','P12CR','P12CS','P12CT','P12CU'].includes(phase)){
                await page.evaluate(()=>{window.__roofusPreviousCrypto=window.crypto;Object.defineProperty(window,'crypto',{configurable:true,value:{subtle:null}});});
                try{const deniedDownload=page.waitForEvent('download',{timeout:500}).then(()=>true,()=>false);await history.getByRole('button',{name:'Download loaded pilot history',exact:true}).click();await page.getByRole('alert').getByText('Browser SHA-256 verification is unavailable. Open RoofUs in a supported secure browser and retry. No file was downloaded.',{exact:true}).waitFor();assert.equal(await deniedDownload,false,'A history file must not download without a SHA-256 checksum.');assert.equal(await history.getByRole('button',{name:'Download loaded pilot history',exact:true}).isDisabled(),false,'The export action must recover after crypto is unavailable.');}
                finally{await page.evaluate(()=>{Object.defineProperty(window,'crypto',{configurable:true,value:window.__roofusPreviousCrypto});delete window.__roofusPreviousCrypto;});}
              }
              const partial=await readExport();assert.equal(partial.complete,false);assert.equal(partial.nextBeforeRevision,3);assert.equal(partial.items.length,25);
              assert.deepEqual(partial.items.map(e=>e.revision),Array.from({length:25},(_,i)=>27-i));
              if((phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
                await history.getByText('Loaded editions 27 through 3.',{exact:true}).waitFor();
                assert.equal(partial.loadedCount,25);assert.equal(partial.newestRevision,27);assert.equal(partial.oldestRevision,3);
              }
              if(phase==='P12AE'){
                await history.getByText('The JSON handoff includes offline verification data for its loaded event list.',{exact:true}).waitFor();
                assert.deepEqual(partial.integrity,{algorithm:'SHA-256',canonicalization:'roofus-canonical-json-v1',scope:'items',itemCount:25,
                  sha256:createHash('sha256').update(canonicalJsonForTest(partial.items),'utf8').digest('hex')});
                const altered=structuredClone(partial.items);altered[0].facts.note+=' altered';
                assert.notEqual(createHash('sha256').update(canonicalJsonForTest(altered),'utf8').digest('hex'),partial.integrity.sha256,
                  'Changing an exported decision must invalidate the offline history checksum.');
              }
              if(phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU'){
                await history.getByText('SHA-256 manifest covers export metadata and loaded decision list.',{exact:true}).waitFor();
                const {integrity,...body}=partial;
                assert.deepEqual(integrity,{algorithm:'SHA-256',canonicalization:'roofus-canonical-json-v1',scope:'export-body',itemCount:25,
                  sha256:createHash('sha256').update(canonicalJsonForTest(body),'utf8').digest('hex')});
                for(const field of ['branchId','area','complete','nextBeforeRevision','exportedAt']){
                  const altered={...body,[field]:field==='complete'?!body.complete:field==='branchId'?'other-branch':field==='area'?'claims':field==='nextBeforeRevision'?null:'2000-01-01T00:00:00.000Z'};
                  assert.notEqual(createHash('sha256').update(canonicalJsonForTest(altered),'utf8').digest('hex'),integrity.sha256,
                    `Changing export metadata field ${field} must invalidate the offline checksum.`);
                }
              }
              if(phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU'){
                let verificationRequests=0;
                await page.route('**/*',async route=>{if(new URL(route.request().url()).pathname.endsWith('/pilot/history'))verificationRequests++;await route.continue();});
                const verifier=history.getByLabel('Verify a downloaded pilot-history JSON file',{exact:true});
                assert.equal(await verifier.getAttribute('aria-describedby'),'pilot-history-file-limit pilot-history-exact-byte-limit pilot-history-json-depth-limit pilot-history-json-value-limit pilot-history-integrity-limit pilot-history-local-only','The file control must announce its file and parser limits.');
                await history.getByText('The selected file stays in this browser and is not sent to RoofUs. You can select it again after a check.',{exact:true}).waitFor();
                await history.getByText('Wait for a check to finish before choosing another file.',{exact:true}).waitFor();
                await history.getByText('Maximum JSON nesting depth: 128 levels.',{exact:true}).waitFor();
                await history.getByText('UTF-8 byte-order marks at the start of a JSON file are ignored.',{exact:true}).waitFor();
                await history.getByText('Only one leading UTF-8 byte-order mark is ignored; additional markers are rejected.',{exact:true}).waitFor();
                await history.getByText('Files containing only whitespace or a byte-order mark are treated as empty.',{exact:true}).waitFor();
                await history.getByText('Maximum JSON values: 250,000.',{exact:true}).waitFor();
                await history.getByText('Exact byte limit: 16,777,216.',{exact:true}).waitFor();
                await history.getByText('JSON object-key order does not affect verification.',{exact:true}).waitFor();
                await history.getByText('A matching checksum detects changes to this file but does not confirm who created it. The SHA-256 value is stored in the file itself, so someone can modify the content and recalculate the value; it does not prove who created or approved this file.',{exact:true}).waitFor();
                const selectFile=async value=>verifier.setInputFiles({name:'pilot-history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
                const selectRawFile=async raw=>verifier.setInputFiles({name:'pilot-history.json',mimeType:'application/json',buffer:Buffer.from(raw)});
                await page.evaluate(()=>{window.__roofusOriginalHistoryArrayBuffer=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=function(){const original=window.__roofusOriginalHistoryArrayBuffer;return new Promise((resolve,reject)=>setTimeout(()=>original.call(this).then(resolve,reject),100));};});
                try{await selectFile(partial);await history.getByText('Checking selected history file; prior verification details cleared…',{exact:true}).waitFor();assert.equal(await history.getByRole('group',{name:'Pilot history file verification'}).getAttribute('aria-busy'),'true','The verifier group must expose its active check.');assert.equal(await verifier.isDisabled(),true,'The verifier file picker must pause while checking.');await history.getByText('Selected file: pilot-history.json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();assert.equal(await history.getByRole('group',{name:'Pilot history file verification'}).getAttribute('aria-busy'),null,'The verifier must clear its busy state after success.');assert.equal(await verifier.isDisabled(),false,'The verifier file picker must reopen after success.');}finally{await page.evaluate(()=>{Blob.prototype.arrayBuffer=window.__roofusOriginalHistoryArrayBuffer;delete window.__roofusOriginalHistoryArrayBuffer;});}
                const verifiedSummary=history.getByRole('region',{name:'Verified history export summary'});
                await verifiedSummary.getByText(branchAId,{exact:true}).waitFor();await verifiedSummary.getByText('Partial history; continue before revision 3.',{exact:true}).waitFor();
                await verifiedSummary.getByText('Export metadata and decision entries',{exact:true}).waitFor();await verifiedSummary.getByText('Canonical content SHA-256',{exact:true}).waitFor();await verifiedSummary.getByText(partial.integrity.sha256,{exact:true}).waitFor();await verifiedSummary.getByText('Not authenticated by SHA-256',{exact:true}).waitFor();
                await page.evaluate(()=>{window.__roofusCopiedDigest=null;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__roofusCopiedDigest=value;}}});});await history.getByRole('button',{name:'Copy SHA-256',exact:true}).click();await history.getByText('SHA-256 copied.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__roofusCopiedDigest),partial.integrity.sha256,'The embedded checksum copy must use the displayed verified digest.');await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('permission denied');}}}));await history.getByRole('button',{name:'Copy SHA-256',exact:true}).click();await history.getByRole('alert').getByText('Clipboard access is unavailable. The SHA-256 value is selected; use your browser copy command.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>globalThis.getSelection()?.toString()),partial.integrity.sha256,'The embedded checksum must be selected when clipboard access is blocked.');
                const longHistoryName='x'.repeat(240)+'.json';await verifier.setInputFiles({name:longHistoryName,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});const longNameStatus=history.getByRole('status',{name:'Selected history file'});await longNameStatus.getByText('Selected file: '+longHistoryName+' · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();assert.equal(await longNameStatus.evaluate(node=>getComputedStyle(node).overflowWrap),'anywhere','Long embedded filenames must wrap within the workspace.');await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                const recomputedHistory=structuredClone(partial);recomputedHistory.exportedAt='2000-01-01T00:00:00.000Z';const {integrity:recomputedManifest,...recomputedBody}=recomputedHistory;recomputedHistory.integrity={...recomputedManifest,sha256:createHash('sha256').update(canonicalJsonForTest(recomputedBody),'utf8').digest('hex')};assert.notEqual(recomputedHistory.integrity.sha256,partial.integrity.sha256,'The rewritten metadata fixture must have a different embedded checksum.');await selectFile(recomputedHistory);await history.getByText("History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.",{exact:true}).waitFor();await history.getByRole('region',{name:'Verified history export summary'}).getByText('2000-01-01T00:00:00.000Z',{exact:true}).waitFor();await page.evaluate(()=>{window.__roofusPreviousCrypto=window.crypto;Object.defineProperty(window,'crypto',{configurable:true,value:{subtle:null}});});try{await selectFile(partial);await history.getByRole('alert').getByText("Browser SHA-256 verification is unavailable. Open this verifier in a supported secure browser and retry.",{exact:true}).waitFor();assert.equal(await history.getByRole('region',{name:'Verified history export summary'}).count(),0,'The embedded verifier must not leave a stale summary when SHA-256 is unavailable.');}finally{await page.evaluate(()=>{Object.defineProperty(window,'crypto',{configurable:true,value:window.__roofusPreviousCrypto});delete window.__roofusPreviousCrypto;});}
                const unsupportedSchema=structuredClone(partial);unsupportedSchema.schema='roofus.pilot-history.v2';await selectFile(unsupportedSchema);
                await history.getByText('History export uses an unsupported schema version.',{exact:true}).waitFor();
                await selectRawFile(String.fromCharCode(0xFEFF)+JSON.stringify(partial));await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await selectRawFile(String.fromCharCode(0xFEFF,0xFEFF)+JSON.stringify(partial));await history.getByText('History export is not valid JSON.',{exact:true}).waitFor();
                await selectRawFile('['+'null,'.repeat(249998)+'null]');await history.getByText('History export must be a JSON object.',{exact:true}).waitFor();
                await selectRawFile('['+'null,'.repeat(249999)+'null]');const valueLimitAlert=history.getByRole('alert');assert.equal(await valueLimitAlert.getAttribute('aria-atomic'),'true','Value-limit errors must be announced as complete alerts.');await valueLimitAlert.getByText('History JSON structure exceeds the 250,000-value limit.',{exact:true}).waitFor();assert.equal(await verifier.getAttribute('aria-invalid'),'true','The file control must expose an invalid verification result.');assert.equal(await verifier.getAttribute('aria-errormessage'),'pilot-history-verification-status','The file control must reference its current error message.');
                let nestingBoundaryValue=0;for(let i=0;i<124;i++)nestingBoundaryValue=[nestingBoundaryValue];
                const exactBoundary=structuredClone(partial);exactBoundary.items[0].facts.nestingBoundary=nestingBoundaryValue;
                const boundaryEntry=exactBoundary.items[0];boundaryEntry.sha256=createHash('sha256').update(canonicalJsonForTest({revision:boundaryEntry.revision,branchId:exactBoundary.branchId,kind:boundaryEntry.kind,actor:boundaryEntry.actor,facts:boundaryEntry.facts}),'utf8').digest('hex');
                const {integrity:boundaryIntegrity,...boundaryBody}=exactBoundary;exactBoundary.integrity={...boundaryIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(boundaryBody),'utf8').digest('hex')};
                await selectFile(exactBoundary);await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                const reorderedKeys=Object.fromEntries(Object.entries(partial).reverse());reorderedKeys.items=structuredClone(partial.items);reorderedKeys.items[0].facts=Object.fromEntries(Object.entries(reorderedKeys.items[0].facts).reverse());
                await selectFile(reorderedKeys);await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await selectRawFile('');await history.getByText('History file is empty.',{exact:true}).waitFor();await selectRawFile('  \t\r\n ');await history.getByText('History file is empty.',{exact:true}).waitFor();await selectRawFile(String.fromCharCode(0xFEFF));await history.getByText('History file is empty.',{exact:true}).waitFor();
                await page.evaluate(()=>{window.__roofusOriginalBlobArrayBuffer=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=()=>Promise.reject(new Error('synthetic local read failure'));});
                try{await selectFile(partial);await history.getByText('History file could not be read in this browser.',{exact:true}).waitFor();assert.equal(await history.getByRole('group',{name:'Pilot history file verification'}).getAttribute('aria-busy'),null,'A failed history file read must clear the busy state.');assert.equal(await verifier.isDisabled(),false,'A failed history file read must reopen the picker.');}finally{await page.evaluate(()=>{Blob.prototype.arrayBuffer=window.__roofusOriginalBlobArrayBuffer;delete window.__roofusOriginalBlobArrayBuffer;});}
                const unsupportedIntegrity=structuredClone(partial);unsupportedIntegrity.integrity.canonicalization='unknown-canonicalization';await selectFile(unsupportedIntegrity);
                await history.getByText('History export uses an unsupported integrity format.',{exact:true}).waitFor();
                const invalidIntegrityCount=structuredClone(partial);invalidIntegrityCount.integrity.itemCount--;await selectFile(invalidIntegrityCount);
                await history.getByText('History integrity item count does not match the exported decisions.',{exact:true}).waitFor();
                const invalidIntegrityHash=structuredClone(partial);invalidIntegrityHash.integrity.sha256='not-a-sha256-value';await selectFile(invalidIntegrityHash);
                await history.getByText('History integrity checksum must be a 64-character SHA-256 value.',{exact:true}).waitFor();
                const duplicateFieldText=JSON.stringify(partial).replace('\"schema\":\"roofus.pilot-history.v1\"','\"schema\":\"roofus.pilot-history.v1\",\"schema\":\"roofus.pilot-history.v1\"');
                await selectRawFile(duplicateFieldText);await history.getByText('History export contains duplicate JSON object fields. Escaped field names are also treated as duplicates.',{exact:true}).waitFor();
                const escapedDuplicateText=JSON.stringify(partial).replace('\"schema\":\"roofus.pilot-history.v1\"','\"schema\":\"roofus.pilot-history.v1\",\"\\u0073chema\":\"roofus.pilot-history.v1\"');
                await selectRawFile(escapedDuplicateText);await history.getByText('History export contains duplicate JSON object fields. Escaped field names are also treated as duplicates.',{exact:true}).waitFor();
                const duplicateNestedText=JSON.stringify(partial).replace('\"kind\":\"pilot_finance\"','\"kind\":\"pilot_finance\",\"kind\":\"pilot_finance\"');
                await selectRawFile(duplicateNestedText);await history.getByText('History export contains duplicate JSON object fields. Escaped field names are also treated as duplicates.',{exact:true}).waitFor();
                const unsafeNumberText=JSON.stringify(partial).replace('\"loadedCount\":25','\"loadedCount\":9007199254740993');
                await selectRawFile(unsafeNumberText);await history.getByText('History export contains a JSON number outside the safe integer range.',{exact:true}).waitFor();
                const deeplyNestedText=JSON.stringify(partial).slice(0,-1)+',\"extra\":'+'['.repeat(130)+'0'+']'.repeat(130)+'}';
                await selectRawFile(deeplyNestedText);await history.getByText('History JSON structure exceeds the 128-level nesting limit.',{exact:true}).waitFor();
                const invalidStringText=JSON.stringify(partial).replace('\"schema\":\"roofus.pilot-history.v1\"','\"schema\":\"roofus\\q.pilot-history.v1\"');
                await selectRawFile(invalidStringText);await history.getByText('History JSON contains an invalid string escape or character.',{exact:true}).waitFor();
                const truncatedJsonText=JSON.stringify(partial).slice(0,-1);
                await selectRawFile(truncatedJsonText);await history.getByText('History export is not valid JSON.',{exact:true}).waitFor();
                for(const nonObjectJson of ['null','[]','\"history\"']){await selectRawFile(nonObjectJson);await history.getByText('History export must be a JSON object.',{exact:true}).waitFor();}
                await selectFile(partial);await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();assert.equal(await verifier.getAttribute('aria-invalid'),null,'A verified file must clear the prior invalid state.');assert.equal(await verifier.getAttribute('aria-errormessage'),null,'A verified file must clear the prior error association.');
                await verifier.setInputFiles({name:'pilot-history\u202Ejson.exe',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});
                await history.getByText('Selected file: pilot-history[U+202E]json.exe · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();
                await history.getByText('Filename contains hidden control characters; they are shown as Unicode codes. Invisible Unicode markers are made visible as codes.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'pilot history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});await history.getByText('Selected file: pilot history.json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();assert.equal(await history.getByText("Filename contains hidden control characters; they are shown as Unicode codes. Invisible Unicode markers are made visible as codes.",{exact:true}).count(),0,'Ordinary spaces must not be reported as hidden filename characters.');
                await verifier.setInputFiles({name:'pilot history\u200B.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});await history.getByText('Selected file: pilot history[U+200B].json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'pilot-history\u2028\u2060.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});
                await history.getByText('Selected file: pilot-history[U+2028][U+2060].json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();
                await history.getByText('Filename contains hidden control characters; they are shown as Unicode codes. Invisible Unicode markers are made visible as codes.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'pilot\u034f\u115f\u17b4\u180b\u2800\u3164\ufe0f\uffa0\u{e0100}.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});
                await history.getByText('Selected file: pilot[U+034F][U+115F][U+17B4][U+180B][U+2800][U+3164][U+FE0F][U+FFA0][U+E0100].json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();
                await history.getByText('Invisible Unicode markers are made visible as codes.',{exact:false}).waitFor();
                const inconsistent=structuredClone(partial);inconsistent.loadedCount++;const {integrity:inconsistentIntegrity,...inconsistentBody}=inconsistent;
                inconsistent.integrity={...inconsistentIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(inconsistentBody),'utf8').digest('hex')};
                await selectFile(inconsistent);await history.getByText('Loaded decision count does not match the exported history items.',{exact:true}).waitFor();
                assert.equal(await history.getByRole('region',{name:'Verified history export summary'}).count(),0,'A new file check must clear the prior verified scope.');
                const inconsistentRevisions=structuredClone(partial);inconsistentRevisions.newestRevision++;const {integrity:revisionIntegrity,...revisionBody}=inconsistentRevisions;
                inconsistentRevisions.integrity={...revisionIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(revisionBody),'utf8').digest('hex')};
                await selectFile(inconsistentRevisions);await history.getByText('Export revision bounds do not match the included decision history.',{exact:true}).waitFor();
                const unordered=structuredClone(partial);unordered.items[10].revision=unordered.items[9].revision;const {integrity:orderIntegrity,...orderBody}=unordered;
                unordered.integrity={...orderIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(orderBody),'utf8').digest('hex')};
                await selectFile(unordered);await history.getByText('Decision history revisions must be unique and strictly descending.',{exact:true}).waitFor();
                const alteredEvent=structuredClone(partial);alteredEvent.items[0].facts.note+=' altered';const {integrity:eventIntegrity,...eventBody}=alteredEvent;
                alteredEvent.integrity={...eventIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(eventBody),'utf8').digest('hex')};
                await selectFile(alteredEvent);await history.getByText('Decision journal checksum does not match its contents.',{exact:true}).waitFor();
                const invalidEventTime=structuredClone(partial);invalidEventTime.items[0].at='not a UTC timestamp';const {integrity:eventTimeIntegrity,...eventTimeBody}=invalidEventTime;
                invalidEventTime.integrity={...eventTimeIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(eventTimeBody),'utf8').digest('hex')};
                await selectFile(invalidEventTime);await history.getByText('Decision entry timestamp must be a canonical UTC value.',{exact:true}).waitFor();
                const unexpectedField=structuredClone(partial);unexpectedField.items[0].sourceRequestId='synthetic-internal-id';const {integrity:fieldIntegrity,...fieldBody}=unexpectedField;
                unexpectedField.integrity={...fieldIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(fieldBody),'utf8').digest('hex')};
                await selectFile(unexpectedField);await history.getByText('Decision entry contains an unsupported field set.',{exact:true}).waitFor();
                const unexpectedTopLevel=structuredClone(partial);unexpectedTopLevel.internalExportId='synthetic-internal-id';const {integrity:topIntegrity,...topBody}=unexpectedTopLevel;
                unexpectedTopLevel.integrity={...topIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(topBody),'utf8').digest('hex')};
                await selectFile(unexpectedTopLevel);await history.getByText('History export contains unsupported top-level fields.',{exact:true}).waitFor();
                const emptyHistory=structuredClone(partial);emptyHistory.items=[];emptyHistory.loadedCount=0;emptyHistory.newestRevision=null;emptyHistory.oldestRevision=null;emptyHistory.complete=true;emptyHistory.nextBeforeRevision=null;
                const {integrity:emptyIntegrity,...emptyBody}=emptyHistory;emptyHistory.integrity={...emptyIntegrity,itemCount:0,sha256:createHash('sha256').update(canonicalJsonForTest(emptyBody),'utf8').digest('hex')};
                await selectFile(emptyHistory);await history.getByText('History export contains no decision entries.',{exact:true}).waitFor();
                const unexpectedManifest=structuredClone(partial);unexpectedManifest.integrity.extra='not-covered';await selectFile(unexpectedManifest);
                await history.getByText('History integrity manifest contains unsupported fields.',{exact:true}).waitFor();
                const inconsistentScope=structuredClone(partial);inconsistentScope.complete=true;const {integrity:scopeIntegrity,...scopeBody}=inconsistentScope;
                inconsistentScope.integrity={...scopeIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(scopeBody),'utf8').digest('hex')};
                await selectFile(inconsistentScope);await history.getByText('History completeness flag and continuation cursor disagree.',{exact:true}).waitFor();
                const invalidTime=structuredClone(partial);invalidTime.exportedAt='not a UTC timestamp';const {integrity:timeIntegrity,...timeBody}=invalidTime;
                invalidTime.integrity={...timeIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(timeBody),'utf8').digest('hex')};
                await selectFile(invalidTime);await history.getByText('History export time must be a canonical UTC timestamp.',{exact:true}).waitFor();
                const invalidBranch=structuredClone(partial);invalidBranch.branchId='not-a-uuid';const {integrity:branchIntegrity,...branchBody}=invalidBranch;
                invalidBranch.integrity={...branchIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(branchBody),'utf8').digest('hex')};
                await selectFile(invalidBranch);await history.getByText('History export must identify a valid branch UUID.',{exact:true}).waitFor();
                const invalidArea=structuredClone(partial);invalidArea.area='claims';const {integrity:areaIntegrity,...areaBody}=invalidArea;
                invalidArea.integrity={...areaIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(areaBody),'utf8').digest('hex')};
                await selectFile(invalidArea);await history.getByText('History export contains an unsupported business area.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'invalid-utf8.json',mimeType:'application/json',buffer:Buffer.from([0x7b,0x22,0x61,0x22,0x3a,0xc3,0x28,0x7d])});
                await history.getByText('History export must be valid UTF-8 JSON.',{exact:true}).waitFor();
                const exactLimitJson=JSON.stringify(partial);const exactLimitText=exactLimitJson+' '.repeat(16*1024*1024-Buffer.byteLength(exactLimitJson));assert.equal(Buffer.byteLength(exactLimitText),16*1024*1024,'The exact-limit fixture must be 16 MiB.');await verifier.setInputFiles({name:'exact-limit.json',mimeType:'application/json',buffer:Buffer.from(exactLimitText)});await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'oversized.json',mimeType:'application/json',buffer:Buffer.alloc(16*1024*1024+1,0x20)});
                await history.getByText('History file exceeds the 16 MiB verification limit.',{exact:true}).waitFor();
                const boundaryText=JSON.stringify(partial),boundaryBuffer=Buffer.concat([Buffer.from(boundaryText),Buffer.alloc(16*1024*1024-Buffer.byteLength(boundaryText),0x20)]);
                assert.equal(boundaryBuffer.length,16*1024*1024);await verifier.setInputFiles({name:'boundary.json',mimeType:'application/json',buffer:boundaryBuffer});
                await history.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                const tampered=structuredClone(partial);tampered.exportedAt='2000-01-01T00:00:00.000Z';await selectFile(tampered);
                await history.getByText('History export checksum does not match its contents.',{exact:true}).waitFor();
                await selectFile(tampered);await history.getByText('History export checksum does not match its contents.',{exact:true}).waitFor();
                const {integrity,...legacyBody}=partial;const legacy={...legacyBody,integrity:{...integrity,scope:'items',
                  sha256:createHash('sha256').update(canonicalJsonForTest(legacyBody.items),'utf8').digest('hex')}};
                await selectFile(legacy);
                await history.getByText('Legacy history checksum verified for its decision list only; its export metadata is not covered.',{exact:true}).waitFor();
                await selectFile({...legacy,branchId:'legacy-edited-branch'});
                await history.getByText('Legacy history checksum verified for its decision list only; its export metadata is not covered.',{exact:true}).waitFor();
                assert.equal(verificationRequests,0,'Offline history verification must not send the selected file to the server.');
                await page.unroute('**/*');
                progress('verified current and legacy history exports locally without uploading selected files');
              }
              if(phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU'){
                const offlineContext=await browser.newContext();let offlineApiRequests=0;
                const offlinePage=await offlineContext.newPage();offlinePage.setDefaultTimeout(20000);
                offlinePage.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/v1/'))offlineApiRequests++;});
                await offlinePage.goto(origin+'/pilot-history-verifier');
                await offlinePage.getByRole('heading',{name:'Offline pilot-history verification',exact:true}).waitFor();
                await offlinePage.getByText('The selected file stays in this browser and is not sent to RoofUs. You can select it again after a check.',{exact:true}).waitFor();
                await offlinePage.getByText('Wait for a check to finish before choosing another file.',{exact:true}).waitFor();
                await offlinePage.getByText('Maximum JSON nesting depth: 128 levels.',{exact:true}).waitFor();
                await offlinePage.getByText('UTF-8 byte-order marks at the start of a JSON file are ignored.',{exact:true}).waitFor();
                await offlinePage.getByText('Only one leading UTF-8 byte-order mark is ignored; additional markers are rejected.',{exact:true}).waitFor();
                await offlinePage.getByText('Files containing only whitespace or a byte-order mark are treated as empty.',{exact:true}).waitFor();
                await offlinePage.getByText('Maximum JSON values: 250,000.',{exact:true}).waitFor();
                await offlinePage.getByText('Exact byte limit: 16,777,216.',{exact:true}).waitFor();
                await offlinePage.getByText('JSON object-key order does not affect verification.',{exact:true}).waitFor();
                await offlinePage.getByText('A matching checksum detects changes to this file but does not confirm who created it. The SHA-256 value is stored in the file itself, so someone can modify the content and recalculate the value; it does not prove who created or approved this file.',{exact:true}).waitFor();
                const verifier=offlinePage.getByLabel('Verify a downloaded pilot-history JSON file',{exact:true});
                assert.equal(await verifier.getAttribute('aria-describedby'),'pilot-history-file-limit pilot-history-exact-byte-limit pilot-history-json-depth-limit pilot-history-json-value-limit pilot-history-integrity-limit pilot-history-local-only','The offline file control must announce its file and parser limits.');
                const selectFile=async value=>verifier.setInputFiles({name:'pilot-history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
                const selectRawFile=async raw=>verifier.setInputFiles({name:'pilot-history.json',mimeType:'application/json',buffer:Buffer.from(raw)});
                await selectFile(partial);assert.equal(await verifier.inputValue(),'','The offline verifier must clear its file-input value after capturing the selected file so the same file can be selected again.');await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();await selectFile(partial);await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await offlinePage.evaluate(()=>{window.__roofusOriginalHistoryArrayBuffer=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=function(){const original=window.__roofusOriginalHistoryArrayBuffer;return new Promise((resolve,reject)=>setTimeout(()=>original.call(this).then(resolve,reject),100));};});
                try{await selectFile(partial);await offlinePage.getByText('Checking selected history file; prior verification details cleared…',{exact:true}).waitFor();assert.equal(await offlinePage.getByRole('group',{name:'Pilot history file verification'}).getAttribute('aria-busy'),'true','The offline verifier must expose its active check.');assert.equal(await verifier.isDisabled(),true,'The offline file picker must pause while checking.');await offlinePage.getByText('Selected file: pilot-history.json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();assert.equal(await offlinePage.getByRole('group',{name:'Pilot history file verification'}).getAttribute('aria-busy'),null,'The offline verifier must clear its busy state after success.');assert.equal(await verifier.isDisabled(),false,'The offline file picker must reopen after success.');}finally{await offlinePage.evaluate(()=>{Blob.prototype.arrayBuffer=window.__roofusOriginalHistoryArrayBuffer;delete window.__roofusOriginalHistoryArrayBuffer;});}
                const verifiedSummary=offlinePage.getByRole('region',{name:'Verified history export summary'});
                await verifiedSummary.getByText(branchAId,{exact:true}).waitFor();await verifiedSummary.getByText('Partial history; continue before revision 3.',{exact:true}).waitFor();
                await verifiedSummary.getByText('Export metadata and decision entries',{exact:true}).waitFor();await verifiedSummary.getByText('Canonical content SHA-256',{exact:true}).waitFor();await verifiedSummary.getByText(partial.integrity.sha256,{exact:true}).waitFor();await verifiedSummary.getByText('Not authenticated by SHA-256',{exact:true}).waitFor();
                await offlinePage.evaluate(()=>{window.__roofusCopiedDigest=null;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__roofusCopiedDigest=value;}}});});await offlinePage.getByRole('button',{name:'Copy SHA-256',exact:true}).click();await offlinePage.getByText('SHA-256 copied.',{exact:true}).waitFor();assert.equal(await offlinePage.evaluate(()=>window.__roofusCopiedDigest),partial.integrity.sha256,'The standalone checksum copy must use the displayed verified digest.');await offlinePage.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('permission denied');}}}));await offlinePage.getByRole('button',{name:'Copy SHA-256',exact:true}).click();await offlinePage.getByRole('alert').getByText('Clipboard access is unavailable. The SHA-256 value is selected; use your browser copy command.',{exact:true}).waitFor();assert.equal(await offlinePage.evaluate(()=>globalThis.getSelection()?.toString()),partial.integrity.sha256,'The standalone checksum must be selected when clipboard access is blocked.');
                const longHistoryName='x'.repeat(240)+'.json';await verifier.setInputFiles({name:longHistoryName,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});const longNameStatus=offlinePage.getByRole('status',{name:'Selected history file'});await longNameStatus.getByText('Selected file: '+longHistoryName+' · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();assert.equal(await longNameStatus.evaluate(node=>getComputedStyle(node).overflowWrap),'anywhere','Long standalone filenames must wrap within the verifier.');await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                const recomputedHistory=structuredClone(partial);recomputedHistory.exportedAt='2000-01-01T00:00:00.000Z';const {integrity:recomputedManifest,...recomputedBody}=recomputedHistory;recomputedHistory.integrity={...recomputedManifest,sha256:createHash('sha256').update(canonicalJsonForTest(recomputedBody),'utf8').digest('hex')};assert.notEqual(recomputedHistory.integrity.sha256,partial.integrity.sha256,'The rewritten offline metadata fixture must have a different embedded checksum.');await selectFile(recomputedHistory);await offlinePage.getByText("History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.",{exact:true}).waitFor();await offlinePage.getByRole('region',{name:'Verified history export summary'}).getByText('2000-01-01T00:00:00.000Z',{exact:true}).waitFor();await offlinePage.evaluate(()=>{window.__roofusPreviousCrypto=window.crypto;Object.defineProperty(window,'crypto',{configurable:true,value:{subtle:null}});});try{await selectFile(partial);await offlinePage.getByRole('alert').getByText("Browser SHA-256 verification is unavailable. Open this verifier in a supported secure browser and retry.",{exact:true}).waitFor();assert.equal(await offlinePage.getByRole('region',{name:'Verified history export summary'}).count(),0,'The standalone verifier must not leave a stale summary when SHA-256 is unavailable.');}finally{await offlinePage.evaluate(()=>{Object.defineProperty(window,'crypto',{configurable:true,value:window.__roofusPreviousCrypto});delete window.__roofusPreviousCrypto;});}
                const unsupportedSchema=structuredClone(partial);unsupportedSchema.schema='roofus.pilot-history.v2';await selectFile(unsupportedSchema);
                await offlinePage.getByText('History export uses an unsupported schema version.',{exact:true}).waitFor();
                await selectRawFile(String.fromCharCode(0xFEFF)+JSON.stringify(partial));await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await selectRawFile(String.fromCharCode(0xFEFF,0xFEFF)+JSON.stringify(partial));await offlinePage.getByText('History export is not valid JSON.',{exact:true}).waitFor();
                await selectRawFile('['+'null,'.repeat(249998)+'null]');await offlinePage.getByText('History export must be a JSON object.',{exact:true}).waitFor();
                await selectRawFile('['+'null,'.repeat(249999)+'null]');const valueLimitAlert=offlinePage.getByRole('alert');assert.equal(await valueLimitAlert.getAttribute('aria-atomic'),'true','Offline value-limit errors must be announced as complete alerts.');await valueLimitAlert.getByText('History JSON structure exceeds the 250,000-value limit.',{exact:true}).waitFor();assert.equal(await verifier.getAttribute('aria-invalid'),'true','The offline file control must expose an invalid verification result.');assert.equal(await verifier.getAttribute('aria-errormessage'),'pilot-history-verification-status','The offline file control must reference its current error message.');
                let nestingBoundaryValue=0;for(let i=0;i<124;i++)nestingBoundaryValue=[nestingBoundaryValue];
                const exactBoundary=structuredClone(partial);exactBoundary.items[0].facts.nestingBoundary=nestingBoundaryValue;
                const boundaryEntry=exactBoundary.items[0];boundaryEntry.sha256=createHash('sha256').update(canonicalJsonForTest({revision:boundaryEntry.revision,branchId:exactBoundary.branchId,kind:boundaryEntry.kind,actor:boundaryEntry.actor,facts:boundaryEntry.facts}),'utf8').digest('hex');
                const {integrity:boundaryIntegrity,...boundaryBody}=exactBoundary;exactBoundary.integrity={...boundaryIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(boundaryBody),'utf8').digest('hex')};
                await selectFile(exactBoundary);await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                const reorderedKeys=Object.fromEntries(Object.entries(partial).reverse());reorderedKeys.items=structuredClone(partial.items);reorderedKeys.items[0].facts=Object.fromEntries(Object.entries(reorderedKeys.items[0].facts).reverse());
                await selectFile(reorderedKeys);await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await selectRawFile('');await offlinePage.getByText('History file is empty.',{exact:true}).waitFor();await selectRawFile('  \t\r\n ');await offlinePage.getByText('History file is empty.',{exact:true}).waitFor();await selectRawFile(String.fromCharCode(0xFEFF));await offlinePage.getByText('History file is empty.',{exact:true}).waitFor();
                await offlinePage.evaluate(()=>{window.__roofusOriginalBlobArrayBuffer=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=()=>Promise.reject(new Error('synthetic local read failure'));});
                try{await selectFile(partial);await offlinePage.getByText('History file could not be read in this browser.',{exact:true}).waitFor();assert.equal(await offlinePage.getByRole('group',{name:'Pilot history file verification'}).getAttribute('aria-busy'),null,'A failed offline file read must clear the busy state.');assert.equal(await verifier.isDisabled(),false,'A failed offline file read must reopen the picker.');}finally{await offlinePage.evaluate(()=>{Blob.prototype.arrayBuffer=window.__roofusOriginalBlobArrayBuffer;delete window.__roofusOriginalBlobArrayBuffer;});}
                const unsupportedIntegrity=structuredClone(partial);unsupportedIntegrity.integrity.canonicalization='unknown-canonicalization';await selectFile(unsupportedIntegrity);
                await offlinePage.getByText('History export uses an unsupported integrity format.',{exact:true}).waitFor();
                const invalidIntegrityCount=structuredClone(partial);invalidIntegrityCount.integrity.itemCount--;await selectFile(invalidIntegrityCount);
                await offlinePage.getByText('History integrity item count does not match the exported decisions.',{exact:true}).waitFor();
                const invalidIntegrityHash=structuredClone(partial);invalidIntegrityHash.integrity.sha256='not-a-sha256-value';await selectFile(invalidIntegrityHash);
                await offlinePage.getByText('History integrity checksum must be a 64-character SHA-256 value.',{exact:true}).waitFor();
                const duplicateFieldText=JSON.stringify(partial).replace('\"schema\":\"roofus.pilot-history.v1\"','\"schema\":\"roofus.pilot-history.v1\",\"schema\":\"roofus.pilot-history.v1\"');
                await selectRawFile(duplicateFieldText);await offlinePage.getByText('History export contains duplicate JSON object fields. Escaped field names are also treated as duplicates.',{exact:true}).waitFor();
                const escapedDuplicateText=JSON.stringify(partial).replace('\"schema\":\"roofus.pilot-history.v1\"','\"schema\":\"roofus.pilot-history.v1\",\"\\u0073chema\":\"roofus.pilot-history.v1\"');
                await selectRawFile(escapedDuplicateText);await offlinePage.getByText('History export contains duplicate JSON object fields. Escaped field names are also treated as duplicates.',{exact:true}).waitFor();
                const duplicateNestedText=JSON.stringify(partial).replace('\"kind\":\"pilot_finance\"','\"kind\":\"pilot_finance\",\"kind\":\"pilot_finance\"');
                await selectRawFile(duplicateNestedText);await offlinePage.getByText('History export contains duplicate JSON object fields. Escaped field names are also treated as duplicates.',{exact:true}).waitFor();
                const unsafeNumberText=JSON.stringify(partial).replace('\"loadedCount\":25','\"loadedCount\":9007199254740993');
                await selectRawFile(unsafeNumberText);await offlinePage.getByText('History export contains a JSON number outside the safe integer range.',{exact:true}).waitFor();
                const deeplyNestedText=JSON.stringify(partial).slice(0,-1)+',\"extra\":'+'['.repeat(130)+'0'+']'.repeat(130)+'}';
                await selectRawFile(deeplyNestedText);await offlinePage.getByText('History JSON structure exceeds the 128-level nesting limit.',{exact:true}).waitFor();
                const invalidStringText=JSON.stringify(partial).replace('\"schema\":\"roofus.pilot-history.v1\"','\"schema\":\"roofus\\q.pilot-history.v1\"');
                await selectRawFile(invalidStringText);await offlinePage.getByText('History JSON contains an invalid string escape or character.',{exact:true}).waitFor();
                const truncatedJsonText=JSON.stringify(partial).slice(0,-1);
                await selectRawFile(truncatedJsonText);await offlinePage.getByText('History export is not valid JSON.',{exact:true}).waitFor();
                for(const nonObjectJson of ['null','[]','\"history\"']){await selectRawFile(nonObjectJson);await offlinePage.getByText('History export must be a JSON object.',{exact:true}).waitFor();}
                await selectFile(partial);await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();assert.equal(await verifier.getAttribute('aria-invalid'),null,'A verified offline file must clear the prior invalid state.');assert.equal(await verifier.getAttribute('aria-errormessage'),null,'A verified offline file must clear the prior error association.');
                await verifier.setInputFiles({name:'pilot-history\u202Ejson.exe',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});
                await offlinePage.getByText('Selected file: pilot-history[U+202E]json.exe · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();
                await offlinePage.getByText('Filename contains hidden control characters; they are shown as Unicode codes. Invisible Unicode markers are made visible as codes.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'pilot history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});await offlinePage.getByText('Selected file: pilot history.json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();assert.equal(await offlinePage.getByText("Filename contains hidden control characters; they are shown as Unicode codes. Invisible Unicode markers are made visible as codes.",{exact:true}).count(),0,'Ordinary spaces must not be reported as hidden filename characters.');
                await verifier.setInputFiles({name:'pilot history\u200B.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});await offlinePage.getByText('Selected file: pilot history[U+200B].json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'pilot-history\u2028\u2060.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});
                await offlinePage.getByText('Selected file: pilot-history[U+2028][U+2060].json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();
                await offlinePage.getByText('Filename contains hidden control characters; they are shown as Unicode codes. Invisible Unicode markers are made visible as codes.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'pilot\u034f\u115f\u17b4\u180b\u2800\u3164\ufe0f\uffa0\u{e0100}.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(partial))});
                await offlinePage.getByText('Selected file: pilot[U+034F][U+115F][U+17B4][U+180B][U+2800][U+3164][U+FE0F][U+FFA0][U+E0100].json · '+Buffer.byteLength(JSON.stringify(partial))+' bytes',{exact:true}).waitFor();
                await offlinePage.getByText('Invisible Unicode markers are made visible as codes.',{exact:false}).waitFor();
                const inconsistent=structuredClone(partial);inconsistent.loadedCount++;const {integrity:inconsistentIntegrity,...inconsistentBody}=inconsistent;
                inconsistent.integrity={...inconsistentIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(inconsistentBody),'utf8').digest('hex')};
                await selectFile(inconsistent);await offlinePage.getByText('Loaded decision count does not match the exported history items.',{exact:true}).waitFor();
                assert.equal(await offlinePage.getByRole('region',{name:'Verified history export summary'}).count(),0,'A new file check must clear the prior verified scope.');
                const inconsistentRevisions=structuredClone(partial);inconsistentRevisions.oldestRevision--;const {integrity:revisionIntegrity,...revisionBody}=inconsistentRevisions;
                inconsistentRevisions.integrity={...revisionIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(revisionBody),'utf8').digest('hex')};
                await selectFile(inconsistentRevisions);await offlinePage.getByText('Export revision bounds do not match the included decision history.',{exact:true}).waitFor();
                const unordered=structuredClone(partial);unordered.items[10].revision=unordered.items[9].revision;const {integrity:orderIntegrity,...orderBody}=unordered;
                unordered.integrity={...orderIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(orderBody),'utf8').digest('hex')};
                await selectFile(unordered);await offlinePage.getByText('Decision history revisions must be unique and strictly descending.',{exact:true}).waitFor();
                const alteredEvent=structuredClone(partial);alteredEvent.items[0].facts.note+=' altered';const {integrity:eventIntegrity,...eventBody}=alteredEvent;
                alteredEvent.integrity={...eventIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(eventBody),'utf8').digest('hex')};
                await selectFile(alteredEvent);await offlinePage.getByText('Decision journal checksum does not match its contents.',{exact:true}).waitFor();
                const invalidEventTime=structuredClone(partial);invalidEventTime.items[0].at='not a UTC timestamp';const {integrity:eventTimeIntegrity,...eventTimeBody}=invalidEventTime;
                invalidEventTime.integrity={...eventTimeIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(eventTimeBody),'utf8').digest('hex')};
                await selectFile(invalidEventTime);await offlinePage.getByText('Decision entry timestamp must be a canonical UTC value.',{exact:true}).waitFor();
                const unexpectedField=structuredClone(partial);unexpectedField.items[0].sourceRequestId='synthetic-internal-id';const {integrity:fieldIntegrity,...fieldBody}=unexpectedField;
                unexpectedField.integrity={...fieldIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(fieldBody),'utf8').digest('hex')};
                await selectFile(unexpectedField);await offlinePage.getByText('Decision entry contains an unsupported field set.',{exact:true}).waitFor();
                const unexpectedTopLevel=structuredClone(partial);unexpectedTopLevel.internalExportId='synthetic-internal-id';const {integrity:topIntegrity,...topBody}=unexpectedTopLevel;
                unexpectedTopLevel.integrity={...topIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(topBody),'utf8').digest('hex')};
                await selectFile(unexpectedTopLevel);await offlinePage.getByText('History export contains unsupported top-level fields.',{exact:true}).waitFor();
                const emptyHistory=structuredClone(partial);emptyHistory.items=[];emptyHistory.loadedCount=0;emptyHistory.newestRevision=null;emptyHistory.oldestRevision=null;emptyHistory.complete=true;emptyHistory.nextBeforeRevision=null;
                const {integrity:emptyIntegrity,...emptyBody}=emptyHistory;emptyHistory.integrity={...emptyIntegrity,itemCount:0,sha256:createHash('sha256').update(canonicalJsonForTest(emptyBody),'utf8').digest('hex')};
                await selectFile(emptyHistory);await offlinePage.getByText('History export contains no decision entries.',{exact:true}).waitFor();
                const unexpectedManifest=structuredClone(partial);unexpectedManifest.integrity.extra='not-covered';await selectFile(unexpectedManifest);
                await offlinePage.getByText('History integrity manifest contains unsupported fields.',{exact:true}).waitFor();
                const inconsistentScope=structuredClone(partial);inconsistentScope.nextBeforeRevision++;const {integrity:scopeIntegrity,...scopeBody}=inconsistentScope;
                inconsistentScope.integrity={...scopeIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(scopeBody),'utf8').digest('hex')};
                await selectFile(inconsistentScope);await offlinePage.getByText('History completeness flag and continuation cursor disagree.',{exact:true}).waitFor();
                const invalidTime=structuredClone(partial);invalidTime.exportedAt='not a UTC timestamp';const {integrity:timeIntegrity,...timeBody}=invalidTime;
                invalidTime.integrity={...timeIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(timeBody),'utf8').digest('hex')};
                await selectFile(invalidTime);await offlinePage.getByText('History export time must be a canonical UTC timestamp.',{exact:true}).waitFor();
                const invalidBranch=structuredClone(partial);invalidBranch.branchId='not-a-uuid';const {integrity:branchIntegrity,...branchBody}=invalidBranch;
                invalidBranch.integrity={...branchIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(branchBody),'utf8').digest('hex')};
                await selectFile(invalidBranch);await offlinePage.getByText('History export must identify a valid branch UUID.',{exact:true}).waitFor();
                const invalidArea=structuredClone(partial);invalidArea.area='claims';const {integrity:areaIntegrity,...areaBody}=invalidArea;
                invalidArea.integrity={...areaIntegrity,sha256:createHash('sha256').update(canonicalJsonForTest(areaBody),'utf8').digest('hex')};
                await selectFile(invalidArea);await offlinePage.getByText('History export contains an unsupported business area.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'invalid-utf8.json',mimeType:'application/json',buffer:Buffer.from([0x7b,0x22,0x61,0x22,0x3a,0xc3,0x28,0x7d])});
                await offlinePage.getByText('History export must be valid UTF-8 JSON.',{exact:true}).waitFor();
                const exactLimitJson=JSON.stringify(partial);const exactLimitText=exactLimitJson+' '.repeat(16*1024*1024-Buffer.byteLength(exactLimitJson));assert.equal(Buffer.byteLength(exactLimitText),16*1024*1024,'The exact-limit fixture must be 16 MiB.');await verifier.setInputFiles({name:'exact-limit.json',mimeType:'application/json',buffer:Buffer.from(exactLimitText)});await offlinePage.getByText('History export checksum matches the SHA-256 value in this file. This does not authenticate who created or approved it.',{exact:true}).waitFor();
                await verifier.setInputFiles({name:'oversized.json',mimeType:'application/json',buffer:Buffer.alloc(16*1024*1024+1,0x20)});
                await offlinePage.getByText('History file exceeds the 16 MiB verification limit.',{exact:true}).waitFor();
                const tampered=structuredClone(partial);tampered.exportedAt='2000-01-01T00:00:00.000Z';await selectFile(tampered);
                await offlinePage.getByText('History export checksum does not match its contents.',{exact:true}).waitFor();
                await selectFile(tampered);await offlinePage.getByText('History export checksum does not match its contents.',{exact:true}).waitFor();
                const {integrity,...legacyBody}=partial;const legacy={...legacyBody,integrity:{...integrity,scope:'items',
                  sha256:createHash('sha256').update(canonicalJsonForTest(legacyBody.items),'utf8').digest('hex')}};
                await selectFile(legacy);
                await offlinePage.getByText('Legacy history checksum verified for its decision list only; its export metadata is not covered.',{exact:true}).waitFor();
                const emptyLegacy=structuredClone(legacy);emptyLegacy.items=[];emptyLegacy.integrity.itemCount=0;emptyLegacy.integrity.sha256=createHash('sha256').update(canonicalJsonForTest([]),'utf8').digest('hex');
                await selectFile(emptyLegacy);await offlinePage.getByText('History export contains no decision entries.',{exact:true}).waitFor();
                await selectFile({...legacy,branchId:'legacy-edited-branch'});
                await offlinePage.getByText('Legacy history checksum verified for its decision list only; its export metadata is not covered.',{exact:true}).waitFor();
                assert.equal(offlineApiRequests,0,'The public standalone verifier must not call the API with a selected file.');
                await offlineContext.close();
                progress('verified signed-out standalone history verification handles current and legacy files without API requests');
              }
            }
            let failEarlierOnce=true,emptyContinuationOnce=phase==='P12CR';
            if(phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
              await page.route('**/*',async route=>{
                const requestUrl=new URL(route.request().url());
                if(emptyContinuationOnce&&requestUrl.pathname.endsWith('/pilot/history')&&requestUrl.searchParams.get('beforeRevision')==='3'){
                  emptyContinuationOnce=false;
                  const response=await route.fetch(),body=await response.json();assert.equal(response.status(),200,'The synthetic continuation response must be available before it is corrupted.');body.items=[];body.nextBeforeRevision=null;
                  await route.fulfill({status:response.status(),headers:{'content-type':'application/json'},body:JSON.stringify(body)});
                }else if(phase!=='P12CR'&&failEarlierOnce&&requestUrl.pathname.endsWith('/pilot/history')&&requestUrl.searchParams.get('beforeRevision')==='3'){
                  failEarlierOnce=false;
                  await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'TEMPORARY_UNAVAILABLE',message:'Synthetic temporary outage.'})});
                }else await route.continue();
              });
            }
            await history.getByRole('button',{name:'Load earlier pilot decisions',exact:true}).click();
            if(phase==='P12CR'){
              assert.equal(emptyContinuationOnce,false,'The synthetic empty continuation page must be served.');
              const historyAlert=page.getByRole('alert');await historyAlert.waitFor();
              assert.match(await historyAlert.innerText(),/^Pilot history returned an empty continuation page\./);
              assert.equal(await firstPage.count(),25,'An empty continuation page must preserve the first 25 entries.');
              assert.equal(await history.locator(':scope > details > summary').count(),25,'An empty continuation page cannot make partial history look complete.');
              await page.getByRole('button',{name:'Retry pilot decision history',exact:true}).click();
            }else if(phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
              assert.equal(failEarlierOnce,false,'The synthetic outage must target the earlier-page request.');
              const historyAlert=page.getByRole('alert');await historyAlert.waitFor();
              assert.match(await historyAlert.innerText(),/Synthetic temporary outage\./);
              assert.equal(await firstPage.count(),25,'A failed history page must preserve the already loaded entries.');
              assert.equal(await history.locator(':scope > details > summary').count(),25,'A failed history page cannot append partial entries.');
              await page.getByRole('button',{name:'Retry pilot decision history',exact:true}).click();
            }
            await history.getByText('27 decision editions loaded. All available editions are loaded.',{exact:true}).waitFor();
            const summaries=await history.locator(':scope > details > summary').allTextContents();
            assert.deepEqual(summaries.map(x=>Number(x.match(/Edition (\d+)/)?.[1])),Array.from({length:27},(_,i)=>27-i));
            if(phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU'))await page.unroute('**/*');
            if(phase==='P12Z'||phase==='P12AA'||phase==='P12AB'){
              const timestamp=history.locator('time').first();
              await timestamp.waitFor();
              assert.equal(await timestamp.getAttribute('datetime'),new Date(pilotReviewed.at).toISOString(),'Historical timestamps must expose their immutable UTC instant.');
              assert.match(await timestamp.evaluate(el=>el.parentElement?.textContent??''),/^History timestamp · /);
              progress('verified the historical decision timestamp is machine-readable and matches its journal instant');
            }
            progress(phase==='P12Y'||phase==='P12Z'||phase==='P12AA'||phase==='P12AB'||(phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')?'verified a failed page preserves existing decisions and offers a safe exact-request retry':'verified 25-record history pages append without gaps or duplicates');
          }
          if(phase==='P12AA'){
            const copyButton=history.getByRole('button',{name:`Copy checksum for edition ${pilotReviewed.revision}`,exact:true});
            await copyButton.click();
            assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),pilotReviewed.sha256,'Copy checksum must write only the selected immutable event checksum.');
            await history.getByRole('button',{name:`Checksum copied for edition ${pilotReviewed.revision}`,exact:true}).waitFor();
            progress('verified one-click checksum copying preserves the exact journal digest');
          }
          if(phase==='P12AB'){
            const decision=history.locator(':scope > details').first();
            await decision.getByRole('button',{name:`Copy checksum for edition ${pilotReviewed.revision}`,exact:true}).click();
            assert.match(await decision.getByRole('alert').innerText(),/is selected; use your browser's copy command\./);
            assert.equal(await page.evaluate(()=>window.getSelection()?.toString()),pilotReviewed.sha256,'Denied clipboard access should select the exact checksum for manual copying.');
            progress('verified clipboard denial selects the exact hash and explains the manual copy fallback');
          }
          if((phase==='P12AC'||phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
            await history.getByText('Export includes only the loaded entries. Load earlier decisions first for a complete history handoff.',{exact:true}).waitFor({state:'detached'});
            const ready=page.waitForEvent('download');await history.getByRole('button',{name:'Download loaded pilot history',exact:true}).click();const download=await ready;
            const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);const complete=JSON.parse(Buffer.concat(chunks).toString('utf8'));
            assert.equal(complete.schema,'roofus.pilot-history.v1');assert.equal(complete.branchId,branchAId);assert.equal(complete.area,'finance');
            assert.equal(complete.complete,true);assert.equal(complete.nextBeforeRevision,null);
            assert.deepEqual(complete.items.map(e=>e.revision),Array.from({length:27},(_,i)=>27-i));
            assert.equal(complete.items[0].sha256,pilotReviewed.sha256);assert.ok(complete.items.every(e=>e.kind==='pilot_finance'));
            if((phase==='P12AD'||phase==='P12AE'||phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU')){
              await history.getByText('Loaded editions 27 through 1.',{exact:true}).waitFor();
              assert.equal(complete.loadedCount,27);assert.equal(complete.newestRevision,27);assert.equal(complete.oldestRevision,1);
            }
            if(phase==='P12AE')assert.deepEqual(complete.integrity,{algorithm:'SHA-256',canonicalization:'roofus-canonical-json-v1',scope:'items',itemCount:27,
              sha256:createHash('sha256').update(canonicalJsonForTest(complete.items),'utf8').digest('hex')});
            if(phase==='P12AF'||phase==='P12AG'||phase==='P12AH'||phase==='P12AI'||phase==='P12AJ'||phase==='P12AK'||phase==='P12AL'||phase==='P12AM'||phase==='P12AN'||phase==='P12AO'||phase==='P12AP'||phase==='P12AQ'||phase==='P12AR'||phase==='P12AS'||phase==='P12AT'||phase==='P12AU'||phase==='P12AV'||phase==='P12AW'||phase==='P12AX'||phase==='P12AY'||phase==='P12AZ'||phase==='P12BA'||phase==='P12BB'||phase==='P12BC'||phase==='P12BD'||phase==='P12BE'||phase==='P12BF'||phase==='P12BG'||phase==='P12BH'||phase==='P12BI'||phase==='P12BJ'||phase==='P12BK'||phase==='P12BL'||phase==='P12BM'||phase==='P12BN'||phase==='P12BO'||phase==='P12BP'||phase==='P12BQ'||phase==='P12BR'||phase==='P12BS'||phase==='P12BT'||phase==='P12BU'||phase==='P12BV'||phase==='P12BW'||phase==='P12BX'||phase==='P12BY'||phase==='P12BZ'||phase==='P12CA'||phase==='P12CB'||phase==='P12CC'||phase==='P12CD'||phase==='P12CE'||phase==='P12CF'||phase==='P12CG'||phase==='P12CH'||phase==='P12CI'||phase==='P12CJ'||phase==='P12CK'||phase==='P12CL'||phase==='P12CM'||phase==='P12CN'||phase==='P12CO'||phase==='P12CP'||phase==='P12CQ'||phase==='P12CR'||phase==='P12CS'||phase==='P12CT'||phase==='P12CU'){
              const {integrity,...body}=complete;
              assert.deepEqual(integrity,{algorithm:'SHA-256',canonicalization:'roofus-canonical-json-v1',scope:'export-body',itemCount:27,
                sha256:createHash('sha256').update(canonicalJsonForTest(body),'utf8').digest('hex')});
              const altered={...body,complete:false};
              assert.notEqual(createHash('sha256').update(canonicalJsonForTest(altered),'utf8').digest('hex'),integrity.sha256,
                'Changing a complete export to partial must invalidate its offline checksum.');
            }
            progress('verified the downloaded history marks partial versus complete scope and preserves server-verified events');
          }
          progress('verified cursor-backed history preserves prepared and deferred editions with reviewer attribution');
        }else progress('verified the independent rationale is visible with the deferred decision');
      }else progress('verified preparer and independent reviewer attribution for a synthetic business-area decision');
    }else progress('verified the reviewer can inspect the exact prepared checklist and evidence before deciding');
  }

  if(phase==='P12L'){
    progress('checking current signer membership bindings');
    const reviewerMembership=await provisionMembership(db.owner,{issuer:issuer.url,subject:'pilot-authorization-reviewer-'+phase,
      tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants],
      operator:'pilot-authorization',reason:'Synthetic independent company-data reviewer'});
    const preparerCtx={...tenantAWriter,subject:membership.id,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants,...optionalOperatingGrants]};
    const reviewerCtx={...tenantAWriter,subject:reviewerMembership.id,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants]};
    const checklist={pilot_scope:{approved:true,evidenceRef:'synthetic/pilot-scope'},
      accounting_authority:{approved:true,evidenceRef:'synthetic/accounting-authority'},
      operating_policies:{approved:true,evidenceRef:'synthetic/operating-policies'},
      scanner_qualification:{approved:true,evidenceRef:'synthetic/real-engine-qualification'}};
    const prepared=await recordPilotAuthorization(db.pool,preparerCtx,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),
      checklist,note:'Synthetic browser company-data authorization.'},browserScannerAssessment());
    const approved=await recordPilotAuthorization(db.pool,reviewerCtx,branchAId,{action:'review',revision:prepared.revision,
      requestId:randomUUID(),preparedSha256:prepared.sha256,decision:'approved',note:'Synthetic independent browser review.'},browserScannerAssessment());
    assert.equal((await pilotAuthorizationSummary(db.pool,preparerCtx,branchAId,browserScannerAssessment())).authorized,true);
    const revisionBefore=(await db.owner.query('SELECT membership_revision FROM roof_ops.identity_member WHERE id=$1',[reviewerMembership.id])).rows[0].membership_revision;
    await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[reviewerMembership.id]);
    assert.equal((await pilotAuthorizationSummary(db.pool,preparerCtx,branchAId,browserScannerAssessment())).authorized,false,
      'Disabling an approved signer invalidates the company-data authorization.');
    await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=NULL WHERE id=$1',[reviewerMembership.id]);
    const revisionAfter=(await db.owner.query('SELECT membership_revision FROM roof_ops.identity_member WHERE id=$1',[reviewerMembership.id])).rows[0].membership_revision;
    assert.ok(BigInt(revisionAfter)>BigInt(revisionBefore),'Re-enabling a signer still advances the membership revision.');
    assert.equal((await pilotAuthorizationSummary(db.pool,preparerCtx,branchAId,browserScannerAssessment())).authorized,false,
      'Re-enabling the same membership must not revive an old authorization.');
    await assert.rejects(pilotCommand(db.pool,preparerCtx,branchAId,{action:'prepare',area:'finance',revision:0,
      requestId:randomUUID(),mode:'company',evidence:'Synthetic stale approval check',note:'Old signer approval is stale.'},browserScannerAssessment()),
      error=>error.code==='PILOT_COMPANY_AUTHORIZATION_REQUIRED');
    const refreshed=await recordPilotAuthorization(db.pool,preparerCtx,branchAId,{action:'prepare',revision:approved.revision,
      requestId:randomUUID(),checklist,note:'Synthetic reapproval after membership recovery.'},browserScannerAssessment());
    await recordPilotAuthorization(db.pool,reviewerCtx,branchAId,{action:'review',revision:refreshed.revision,
      requestId:randomUUID(),preparedSha256:refreshed.sha256,decision:'approved',note:'Independent synthetic reapproval.'},browserScannerAssessment());
    assert.equal((await pilotAuthorizationSummary(db.pool,preparerCtx,branchAId,browserScannerAssessment())).authorized,true);
    progress('verified disabled, changed and re-enabled signers require fresh authorization');
  }

  progress('suspending the synthetic tenant');
  await transitionTenantLifecycle(db.owner,{tenantId:tenantAWriter.tenantId,action:'suspend',operator:'synthetic-browser-reviewer',operatorIdentityMemberId:membership.id,reason:'Browser verification of immediate tenant suspension'});
  assert.equal((await page.request.get(origin+'/auth/session')).status(),401,'Suspension should revoke the active browser session.');
  assert.equal((await page.request.get(origin+'/v1/documents/recovery-basis')).status(),401,'All tenant-protected routes should reject the suspended session.');

  progress('resuming without restoring old sessions');
  await transitionTenantLifecycle(db.owner,{tenantId:tenantAWriter.tenantId,action:'resume',operator:'synthetic-browser-reviewer',operatorIdentityMemberId:membership.id,reason:'Browser verification of controlled tenant resume'});
  assert.equal((await page.request.get(origin+'/auth/session')).status(),401,'Resume must require a fresh sign-in.');
  await context.clearCookies();await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
  assert.equal((await page.request.get(origin+'/auth/session')).status(),200,'A fresh sign-in should work after resume.');

  progress('verifying new-tenant activation gate');
  const browserRun=randomUUID();
  const preparerOperatorId='synthetic-browser-preparer-'+browserRun;
  const reviewerOperatorId='synthetic-browser-reviewer-'+browserRun;
  const provisioning=await bootstrapCompany(db.owner,{tenantSlug:'browser-provisioning-'+phase.toLowerCase()+'-'+browserRun.slice(0,8),entityCode:'PILOT',
    entityName:'Synthetic Browser Provisioning Pilot',branches:[{code:'NORTH',name:'North'}],
    owner:{issuer:issuer.url,subject:'provisioning-browser-'+phase+'-'+browserRun,operator:'tenant-lifecycle',reason:'Synthetic browser provisioning check'}});
  issuer.control.subject='provisioning-browser-'+phase+'-'+browserRun;
  await context.clearCookies();await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await page.waitForLoadState('domcontentloaded');
  assert.equal((await page.request.get(origin+'/auth/session')).status(),401,'A new workspace must not authenticate while provisioning.');
  const preparerKeys=generateKeyPairSync('ed25519'),reviewerKeys=generateKeyPairSync('ed25519');
  let preparerPrivate=preparerKeys.privateKey.export({type:'pkcs8',format:'pem'}).toString();
  const reviewerPrivate=reviewerKeys.privateKey.export({type:'pkcs8',format:'pem'}).toString();
  const reviewerMembership=await provisionMembership(db.owner,{issuer:issuer.url,subject:'lifecycle-reviewer-'+phase,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
    branchIds:[branchAId,branchA2Id],grants:[...operatingGrants],operator:'tenant-lifecycle',reason:'Synthetic independent control operator identity'});
  const enroll=async(operatorId,member,pair,reason,approver=null)=>{
    const request={operatorId,identityMemberId:member.id,publicKeyPem:pair.publicKey.export({type:'spki',format:'pem'}).toString(),
      enrolledBy:'synthetic-root',reason,requestId:randomUUID()};
    const proofSignature=signControlOperatorEnrollment(request,pair.privateKey.export({type:'pkcs8',format:'pem'}).toString());
    const approvalSignature=approver?signControlOperatorEnrollmentApproval(request,approver.operatorId,approver.privateKey):null;
    return enrollControlOperator(db.owner,{...request,proofSignature,approvalOperatorId:approver?.operatorId??null,approvalSignature});
  };
  await enroll(preparerOperatorId,membership,preparerKeys,'Browser test operator enrollment');
  await enroll(reviewerOperatorId,reviewerMembership,reviewerKeys,'Browser test independent reviewer enrollment',
    {operatorId:preparerOperatorId,privateKey:preparerPrivate});
  const recoveryReviewerOperatorId='synthetic-browser-recovery-reviewer-'+browserRun;
  const recoveryReviewerMembership=await provisionMembership(db.owner,{issuer:issuer.url,subject:'lifecycle-recovery-reviewer-'+phase,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
    branchIds:[branchAId,branchA2Id],grants:[...operatingGrants],operator:'tenant-lifecycle',reason:'Synthetic independent recovery-reviewer identity'});
  const recoveryReviewerKeys=generateKeyPairSync('ed25519');
  let recoveryReviewerPrivate=recoveryReviewerKeys.privateKey.export({type:'pkcs8',format:'pem'}).toString();
  await enroll(recoveryReviewerOperatorId,recoveryReviewerMembership,recoveryReviewerKeys,'Browser test recovery reviewer enrollment',
    {operatorId:preparerOperatorId,privateKey:preparerPrivate});
  const rotatedPreparer=generateKeyPairSync('ed25519'),oldPreparerSignature=signControlOperatorRequest({operatorId:preparerOperatorId,
    action:'tenant.lifecycle',tenantId:provisioning.tenantId,reason:'Signature invalidated after key rotation'},preparerPrivate);
  const rotationId=randomUUID(),rotatedPreparerPublic=rotatedPreparer.publicKey.export({type:'spki',format:'pem'}).toString();
  const rotationReason='Browser test operator key rotation';
  const rotationProof=signControlOperatorRotationProof({targetOperatorId:preparerOperatorId,identityMemberId:membership.id,
    publicKeyPem:rotatedPreparerPublic,rotationId,reason:rotationReason},rotatedPreparer.privateKey.export({type:'pkcs8',format:'pem'}).toString());
  const rotationRequest=signControlOperatorRequest({operatorId:preparerOperatorId,action:'rotate-request',
    targetOperatorId:preparerOperatorId,targetIdentityMemberId:membership.id,newPublicKeyPem:rotatedPreparerPublic,
    rotationId,targetProofSignature:rotationProof,reason:rotationReason},preparerPrivate);
  const rotation=await requestControlOperatorKeyRotation(db.owner,rotationRequest);
  const rotationApproval=signControlOperatorRequest({operatorId:reviewerOperatorId,action:'approve-rotation',rotationId:rotation.rotationId,
    reason:'Browser test independent key rotation approval'},reviewerPrivate);
  await approveControlOperatorKeyRotation(db.owner,rotationApproval);
  await assert.rejects(verifyControlOperatorRequest(db.owner,oldPreparerSignature),error=>error.code==='CONTROL_OPERATOR_SIGNATURE_INVALID');
  preparerPrivate=rotatedPreparer.privateKey.export({type:'pkcs8',format:'pem'}).toString();
  const rotatedPreparerSignature=signControlOperatorRequest({operatorId:preparerOperatorId,action:'synthetic.recovery-key-check',
    tenantId:provisioning.tenantId,reason:'Synthetic browser proof of possession before recovery'},preparerPrivate);
  await revokeControlOperator(db.owner,signControlOperatorRequest({operatorId:reviewerOperatorId,action:'revoke',
    targetOperatorId:preparerOperatorId,reason:'Browser test target key declared lost'},reviewerPrivate));
  const recoveredPreparer=generateKeyPairSync('ed25519'),recoveryRotationId=randomUUID(),recoveryReason='Browser test lost-key recovery proof';
  const recoveredPreparerPublic=recoveredPreparer.publicKey.export({type:'spki',format:'pem'}).toString();
  const targetProofSignature=signControlOperatorRecoveryProof({targetOperatorId:preparerOperatorId,identityMemberId:membership.id,
    publicKeyPem:recoveredPreparerPublic,rotationId:recoveryRotationId,reason:recoveryReason},
    recoveredPreparer.privateKey.export({type:'pkcs8',format:'pem'}).toString());
  const invalidRecoveryRequest=signControlOperatorRequest({operatorId:reviewerOperatorId,action:'recover-request',targetOperatorId:preparerOperatorId,
    targetIdentityMemberId:membership.id,newPublicKeyPem:recoveredPreparerPublic,rotationId:recoveryRotationId,
    targetProofSignature:signControlOperatorRecoveryProof({targetOperatorId:preparerOperatorId,identityMemberId:membership.id,
      publicKeyPem:recoveredPreparerPublic,rotationId:recoveryRotationId,reason:recoveryReason},preparerPrivate),reason:recoveryReason},reviewerPrivate);
  await assert.rejects(requestControlOperatorKeyRotation(db.owner,invalidRecoveryRequest),error=>error.code==='CONTROL_OPERATOR_RECOVERY_PROOF_INVALID');
  const recoveryRequest=signControlOperatorRequest({operatorId:reviewerOperatorId,action:'recover-request',targetOperatorId:preparerOperatorId,
    targetIdentityMemberId:membership.id,newPublicKeyPem:recoveredPreparerPublic,rotationId:recoveryRotationId,targetProofSignature,reason:recoveryReason},reviewerPrivate);
  const recovery=await requestControlOperatorKeyRotation(db.owner,recoveryRequest);
  const recoveryApproval=signControlOperatorRequest({operatorId:recoveryReviewerOperatorId,action:'approve-rotation',rotationId:recovery.rotationId,
    reason:'Independent browser recovery review'},recoveryReviewerPrivate);
  await approveControlOperatorKeyRotation(db.owner,recoveryApproval);
  await assert.rejects(verifyControlOperatorRequest(db.owner,rotatedPreparerSignature),error=>error.code==='CONTROL_OPERATOR_SIGNATURE_INVALID');
  preparerPrivate=recoveredPreparer.privateKey.export({type:'pkcs8',format:'pem'}).toString();
  recoveryReviewerPrivate='';
  const activationWithoutReview=signControlOperatorRequest({operatorId:preparerOperatorId,tenantId:provisioning.tenantId,
    action:'activate',reason:'Activation without review'},preparerPrivate);
  await assert.rejects(withVerifiedControlOperator(db.owner,activationWithoutReview,(operator,operatorIdentityMemberId)=>transitionTenantLifecycle(db.owner,
    {tenantId:provisioning.tenantId,action:'activate',operator,operatorIdentityMemberId,reason:'Activation without review'})),error=>error.code==='TENANT_ACTIVATION_REVIEW_REQUIRED');
  const checklist={tenant_identity_verified:true,legal_entity_reviewed:true,initial_branches_reviewed:true,owner_access_reviewed:true,
    authentication_recovery_reviewed:true,financial_effects_reviewed:true};
  const prepareRequest=signControlOperatorRequest({operatorId:preparerOperatorId,tenantId:provisioning.tenantId,action:'prepare',
    reason:'Signed-in browser synthetic readiness checklist',checklist},preparerPrivate);
  const prepared=await withVerifiedControlOperator(db.owner,prepareRequest,(operator,operatorIdentityMemberId)=>recordTenantActivationReadiness(db.owner,
    {tenantId:provisioning.tenantId,action:'prepare',operator,operatorIdentityMemberId,reason:'Signed-in browser synthetic readiness checklist',checklist}));
  const approveRequest=signControlOperatorRequest({operatorId:reviewerOperatorId,tenantId:provisioning.tenantId,action:'approve',
    reason:'Independent browser synthetic readiness review',reviewId:prepared.reviewId},reviewerPrivate);
  const approval=await withVerifiedControlOperator(db.owner,approveRequest,(operator,operatorIdentityMemberId)=>recordTenantActivationReadiness(db.owner,
    {tenantId:provisioning.tenantId,action:'approve',operator,operatorIdentityMemberId,reason:'Independent browser synthetic readiness review',reviewId:prepared.reviewId}));
  const reviewerActivation=signControlOperatorRequest({operatorId:reviewerOperatorId,tenantId:provisioning.tenantId,action:'activate',
    reason:'Reviewer activation blocked'},reviewerPrivate);
  await assert.rejects(withVerifiedControlOperator(db.owner,reviewerActivation,(operator,operatorIdentityMemberId)=>transitionTenantLifecycle(db.owner,
    {tenantId:provisioning.tenantId,action:'activate',operator,operatorIdentityMemberId,reason:'Reviewer activation blocked'})),error=>error.code==='TENANT_ACTIVATION_REVIEW_REQUIRED');
  const activateRequest=signControlOperatorRequest({operatorId:preparerOperatorId,tenantId:provisioning.tenantId,action:'activate',
    reason:'Activation after independent review'},preparerPrivate);
  const activated=await withVerifiedControlOperator(db.owner,activateRequest,(operator,operatorIdentityMemberId)=>transitionTenantLifecycle(db.owner,
    {tenantId:provisioning.tenantId,action:'activate',operator,operatorIdentityMemberId,reason:'Activation after independent review'}));
  assert.equal(activated.activationApprovalEventId,approval.id,'Lifecycle activation should retain the reviewer approval reference.');
  await context.clearCookies();await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
  assert.equal((await page.request.get(origin+'/auth/session')).status(),200,'The new workspace should authenticate after operator activation and fresh sign-in.');
  const reviewerSigned=signControlOperatorRequest({operatorId:reviewerOperatorId,action:'synthetic.membership-disable-check',
    tenantId:provisioning.tenantId,reason:'Synthetic browser membership revocation check'},reviewerPrivate);
  assert.equal(await verifyControlOperatorRequest(db.owner,reviewerSigned),reviewerOperatorId);
  await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[reviewerMembership.id]);
  assert.equal((await db.owner.query('SELECT status FROM roof_ops.control_operator_key WHERE operator_id=$1',[reviewerOperatorId])).rows[0].status,'revoked');
  await assert.rejects(verifyControlOperatorRequest(db.owner,reviewerSigned),error=>error.code==='CONTROL_OPERATOR_NOT_ENROLLED');
  await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=NULL WHERE id=$1',[reviewerMembership.id]);
  await assert.rejects(verifyControlOperatorRequest(db.owner,reviewerSigned),error=>error.code==='CONTROL_OPERATOR_NOT_ENROLLED');
  progress('verified membership disable permanently revokes the linked operator key');
  assert.deepEqual(errors,[],'No browser runtime errors should occur.');
  await context.close();
  console.log(phase+' signed-in Chromium tenant suspension and fresh-session recovery passed.');
  console.log('ℹ tests 1');console.log('ℹ pass 1');console.log('ℹ fail 0');
}finally{
  if(browser)await browser.close();if(app)await app.close();
  if(listener)await new Promise(resolve=>listener.close(resolve));
  if(issuer)await issuer.close();await db.close();await rm(web,{recursive:true,force:true});
}
