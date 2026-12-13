import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {withScope} from '../../dist/src/db/scope.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

async function verify(){
const phase=process.argv[2];
const workflows={
  P7GZ:['scope-quantity-workflow','verifyScopeQuantities'],
  P7HA:['scope-quantity-comparison','verifyQuantityDifferences'],
  P7HB:['scope-quantity-comparison','verifyQuantityDifferences'],
  P7HC:['scope-rate-comparison','verifyScopeRates'],
  P7HD:['scope-waste-comparison','verifyScopeWaste'],
  P7HE:['scope-line-locator','verifyLineSourceLocators'],
  P7HF:['scope-measurement-link','verifyRoofMeasurementLink'],
  P7HG:['scope-line-inclusion','verifyScopeInclusion'],
  P7HH:['scope-line-tax','verifyLineTax'],
  P7HI:['scope-line-depreciation','verifyLineDepreciation'],
  P7HJ:['scope-line-cash-value','verifyLineCashValue'],
  P7HK:['scope-line-location','verifyLineLocation'],
  P7HL:['scope-code-match','verifyReviewedCodeMatch'],
  P7HM:['scope-split-match','verifySplitMatches'],
  P7HN:['scope-fact-discrepancies','verifyFactDiscrepancies'],
  P7HO:['scope-worksheet-return','verifyWorksheetReturn'],
  P7HP:['scope-worksheet-clarifications','verifyWorksheetQuestions'],
  P7HQ:['scope-worksheet-resolution','verifyQuestionResolution'],
  P7HR:['scope-edition-comparison','verifyEditionComparison'],
  P7HS:['scope-decision-carry','verifyDecisionCarry'],
  P7HT:['scope-package-discrepancies','verifyPackageDiscrepancies'],
  P7HU:['supplement-line-allocations','verifyDeterminationAllocations'],
  P7HV:['customer-amendment-draft','verifyCustomerAmendment'],
  P7HW:['customer-amendment-prices','verifyAmendmentPrices'],
  P7HX:['amendment-presentation-review','verifyAmendmentReview'],
  P7HY:['amendment-customer-editions','verifyCustomerEditions'],
  P7HZ:['amendment-presentation-receipts','verifyPresentationReceipts'],
  P7IA:['amendment-signature-evidence','verifySignatureEvidence'],
  P7IB:['amendment-customer-responses','verifyCustomerResponses'],
  P7IC:['amendment-pending-replacement','verifyPendingReplacement'],
  P7ID:['amendment-signed-instruments','verifySignedInstruments'],
  P7IE:['amendment-authority-reconciliation','verifyAuthorityReconciliation'],
  P7IF:['customer-authority-queue','verifyCustomerAuthorityQueue'],
  P7IG:['mortgage-collection-case','verifyMortgageCase'],
  P7IH:['mortgage-required-endorsements','verifyRequiredEndorsements'],
  P7II:['mortgage-endorsement-evidence','verifyEndorsementEvidence'],
  P7IJ:['mortgage-lender-checklist','verifyLenderChecklist'],
  P7IK:['mortgage-lender-packet','verifyLenderPacket'],
  P7IL:['mortgage-returned-documents','verifyReturnedDocuments'],
  P7IM:['mortgage-check-custody','verifyMortgageCustody'],
  P7IN:['mortgage-lender-draws','verifyLenderDraws'],
  P7IO:['mortgage-inspection-appointments','verifyInspectionAppointments'],
  P7IP:['mortgage-inspection-outcomes','verifyInspectionOutcomes'],
  P7IQ:['mortgage-draw-release-matches','verifyDrawReleaseMatches'],
  P7IR:['mortgage-stopped-checks','verifyStoppedChecks'],
  P7IS:['claim-depreciation-file','verifyDepreciationFile'],
  P7IT:['depreciation-filing-deadline','verifyFilingDeadline'],
  P7IU:['depreciation-completion-evidence','verifyCompletionEvidence'],
  P7IV:['depreciation-request-packet','verifyRequestPacket'],
  P7IW:['depreciation-packet-readiness','verifyPacketReadiness'],
  P7IX:['depreciation-filing-receipt','verifyFilingReceipt'],
  P7IY:['depreciation-carrier-deficiencies','verifyCarrierDeficiencies'],
  P7IZ:['depreciation-deficiency-reply','verifyDeficiencyReply'],
  P7JA:['depreciation-carrier-decision','verifyDepreciationDecision'],
  P7JB:['depreciation-receipt-match','verifyDecisionReceiptMatch'],
  P7JC:['depreciation-recoverability-review','verifyRecoverabilityReview'],
  P7JD:['collection-payer-dispute','verifyPayerDispute','job'],
  P7JE:['collection-dispute-owner','verifyDisputeOwner','job'],
  P7JF:['collection-payment-promise','verifyCollectionPromise','job'],
  P7JG:['collection-promise-revision','verifyPromiseRevision','job'],
  P7JH:['collection-promise-fulfillment','verifyPromiseFulfillment','job'],
  P7JI:['collection-promise-as-of','verifyPromiseAsOf','job'],
  P7JJ:['collection-dispute-resolution','verifyDisputeResolution','job'],
  P7JK:['collection-followup-queue','verifyFollowupQueue'],
  P7JL:['controller-collection-exceptions','verifyControllerExceptions'],
  P7JM:['dated-collections-handoff','verifyDatedCollectionsHandoff'],
  P7JN:['wip-contract-facts','verifyContractFacts','job'],
  P7JO:['wip-performance-obligations','verifyPerformanceObligations','job'],
  P7JP:['wip-policy-versions','verifyWipPolicyVersions','branch'],
  P7JQ:['wip-policy-approval','verifyPolicyApproval','branch'],
  P7JR:['wip-policy-assignment','verifyPolicyAssignment','job'],
  P7JS:['wip-approved-price-bridge','verifyApprovedPriceBridge','job'],
  P7JT:['wip-pending-price','verifyPendingPrice','job'],
  P7JU:['wip-price-effective-dates','verifyPriceEffectiveDates','job'],
  P7JV:['wip-cost-inventory','verifyCostInventory','job'],
  P7JW:['wip-cost-classification','verifyCostClassification','job'],
  P7JX:['wip-cost-splits','verifyCostSplits','job'],
  P7JY:['wip-stored-material-costs','verifyStoredMaterialCosts','job'],
  P7JZ:['wip-cutoff-cost-exceptions','verifyCostCutoffExceptions','job'],
  P7KA:['wip-cost-adjustments','verifyCostAdjustments','job'],
  P7KB:['wip-forecast-detail','verifyForecastDetail','job'],
  P7KC:['wip-forecast-overlap','verifyForecastOverlap','job'],
  P7KD:['wip-forecast-revision-bridge','verifyForecastRevisionBridge','job'],
  P7KE:['wip-margin-movement','verifyMarginMovement','job'],
  P7KF:['wip-forecast-cost-basis','verifyForecastCostBasis','job'],
  P7KG:['wip-loss-review','verifyForecastLossReview','job'],
  P7KH:['wip-obligation-acceptance','verifyObligationAcceptance','job'],
  P7KI:['wip-cost-remeasurement','verifyCostRemeasurement','job'],
  P7KJ:['wip-completion-ceiling','verifyCompletionCeiling','job'],
  P7KK:['wip-billing-reconciliation','verifyBillingReconciliation','job'],
  P7KL:['wip-customer-retainage','verifyCustomerRetainage','job'],
  P7KM:['wip-subcontract-retainage-comparison','verifySubcontractRetainageComparison','job'],
  P7KN:['wip-contract-position','verifyContractPosition','job'],
  P7KO:['wip-external-control','verifyExternalControl','job'],
  P7KP:['wip-reconciling-item','verifyReconcilingItem','job'],
  P7KQ:['wip-period-rollforward','verifyPeriodRollforward','job'],
  P7KR:['wip-freeze-reopen','verifyFreezeReopen','job'],
  P7KS:['wip-controller-exception-queue','verifyControllerExceptionQueue','job'],
  P7KT:['wip-controller-handoff','verifyControllerHandoff','job'],
  P7KT1:['wip-controller-handoff','verifyControllerHandoff','job'],
  P8A:['physical-stock-counts','verifyPhysicalStockCounts','branch'],
  P8B:['physical-stock-counts','verifyPhysicalStockCounts','branch'],
  P8C:['physical-stock-counts','verifyPhysicalStockCounts','branch'],
  P8D:['physical-stock-counts','verifyPhysicalStockCounts','branch'],
  P8E:['inventory-phase-e','verifyInventoryPhase','branch'],
  P8F:['inventory-phase-f','verifyInventoryPhase','branch'],
  P8G:['inventory-phase-g','verifyInventoryPhase','branch'],
  P8H:['inventory-phase-h','verifyInventoryPhase','branch'],
  P8I:['inventory-phase-i','verifyInventoryPhase','branch'],
  P8J:['inventory-phase-j','verifyInventoryPhase','branch'],
  P8K:['inventory-phase-k','verifyInventoryPhase','branch'],
  P8L:['inventory-phase-l','verifyInventoryPhase','branch'],
  P8M:['inventory-phase-m','verifyInventoryPhase','branch'],
  P8N:['inventory-phase-n','verifyInventoryPhase','branch'],
  P8O:['inventory-phase-o','verifyInventoryPhase','branch'],
  P8P:['inventory-phase-p','verifyInventoryPhase','branch'],
  P8Q:['inventory-phase-q','verifyInventoryPhase','branch'],
  P8R:['inventory-phase-r','verifyInventoryPhase','branch'],
  P8S:['inventory-phase-s','verifyInventoryPhase','branch'],
  P8T:['inventory-phase-t','verifyInventoryPhase','branch'],
  P8U:['inventory-phase-u','verifyInventoryPhase','branch'],
  P8V:['inventory-phase-v','verifyInventoryPhase','branch'],
  P8W:['inventory-phase-w','verifyInventoryPhase','branch'],
  P8X:['inventory-phase-x','verifyInventoryPhase','branch'],
  P8Y:['inventory-phase-y','verifyInventoryPhase','branch'],
  P8Z:['inventory-phase-z','verifyInventoryPhase','branch'],
  P8AA:['inventory-phase-aa','verifyInventoryPhase','branch'],
  P8AB:['inventory-phase-ab','verifyInventoryPhase','branch'],
  P8AC:['inventory-phase-ac','verifyInventoryPhase','branch'],
  P8AD:['inventory-phase-ad','verifyInventoryPhase','branch'],
  P8AE:['inventory-phase-ae','verifyInventoryPhase','branch'],
  P8AF:['inventory-phase-af','verifyInventoryPhase','branch'],
  P8AG:['inventory-phase-ag','verifyInventoryPhase','branch'],
  P8AH:['inventory-phase-ah','verifyInventoryPhase','branch'],
  P8AI:['inventory-phase-ai','verifyInventoryPhase','branch'],
  P8AJ:['inventory-phase-aj','verifyInventoryPhase','branch'],
  P8AK:['inventory-phase-ak','verifyInventoryPhase','branch'],
  P8AL:['inventory-phase-al','verifyInventoryPhase','branch'],
  P8AM:['inventory-phase-am','verifyInventoryPhase','branch'],
  P8AN:['inventory-phase-an','verifyInventoryPhase','branch'],
  P8AO:['inventory-phase-ao','verifyInventoryPhase','branch'],
  P8AP:['inventory-phase-ap','verifyInventoryPhase','branch'],
  P8AQ:['inventory-phase-aq','verifyInventoryPhase','branch'],
  P8AR:['inventory-phase-ar','verifyInventoryPhase','branch'],
  P8AS:['inventory-phase-as','verifyInventoryPhase','branch'],
  P8AT:['inventory-phase-at','verifyInventoryPhase','branch'],
  P8AU:['inventory-phase-au','verifyInventoryPhase','branch'],
  P8AV:['inventory-phase-av','verifyInventoryPhase','branch'],
  P8AW:['inventory-phase-aw','verifyInventoryPhase','branch'],
  P8AX:['inventory-phase-ax','verifyInventoryPhase','branch'],
  P8AY:['inventory-phase-ay','verifyInventoryPhase','branch'],
  P8AZ:['inventory-phase-az','verifyInventoryPhase','branch'],
  P8BA:['inventory-phase-ba','verifyInventoryPhase','branch'],
  P8BB:['inventory-phase-bb','verifyInventoryPhase','branch'],
  P8BC:['inventory-phase-bc','verifyInventoryPhase','branch'],
  P8BD:['inventory-phase-bd','verifyInventoryPhase','branch'],
  P8BE:['inventory-phase-be','verifyInventoryPhase','branch'],
  P8BF:['inventory-phase-bf','verifyInventoryPhase','branch'],
  P8BG:['inventory-phase-bg','verifyInventoryPhase','branch'],
  P8BH:['inventory-phase-bh','verifyInventoryPhase','branch'],
  P8BI:['inventory-phase-bi','verifyInventoryPhase','branch'],
  P8BJ:['inventory-phase-bj','verifyInventoryPhase','branch'],
  P8BK:['inventory-phase-bk','verifyInventoryPhase','branch'],
  P8BL:['inventory-phase-bl','verifyInventoryPhase','branch'],
  P8BM:['inventory-phase-bm','verifyInventoryPhase','branch'],
  P8BN:['inventory-phase-bn','verifyInventoryPhase','branch'],
  P8BO:['inventory-phase-bo','verifyInventoryPhase','branch'],
  P8BP:['inventory-phase-bp','verifyInventoryPhase','branch'],
  P8BQ:['inventory-phase-bq','verifyInventoryPhase','branch'],
  P8BR:['inventory-phase-br','verifyInventoryPhase','branch'],
  P8BS:['inventory-phase-bs','verifyInventoryPhase','branch'],
  P8BT:['inventory-phase-bt','verifyInventoryPhase','branch'],
  P8BU:['inventory-phase-bu','verifyInventoryPhase','branch'],
  P8BV:['inventory-phase-bv','verifyInventoryPhase','branch'],
  P8BW:['inventory-phase-bw','verifyInventoryPhase','branch'],
  P8BX:['inventory-phase-bx','verifyInventoryPhase','branch'],
  P8BY:['inventory-phase-by','verifyInventoryPhase','branch'],
  P8BZ:['inventory-phase-bz','verifyInventoryPhase','branch'],
  P8CA:['inventory-phase-ca','verifyInventoryPhase','branch'],
  P8CB:['inventory-phase-cb','verifyInventoryPhase','branch'],
  P8CC:['inventory-phase-cc','verifyInventoryPhase','branch'],
  P8CD:['inventory-phase-cd','verifyInventoryPhase','branch'],
  P8CE:['inventory-phase-ce','verifyInventoryPhase','branch'],
  P8CF:['inventory-phase-cf','verifyInventoryPhase','branch'],
  P8CG:['inventory-phase-cg','verifyInventoryPhase','branch'],
  P8CH:['inventory-phase-ch','verifyInventoryPhase','branch'],
  P8CI:['inventory-phase-ci','verifyInventoryPhase','branch'],
  P8CJ:['inventory-phase-cj','verifyInventoryPhase','branch'],
  P8CK:['inventory-phase-ck','verifyInventoryPhase','branch'],
  P8CL:['inventory-phase-cl','verifyInventoryPhase','branch'],
  P8CM:['inventory-phase-cm','verifyInventoryPhase','branch'],
  P8CN:['inventory-phase-cn','verifyInventoryPhase','branch'],
  P8CO:['inventory-phase-co','verifyInventoryPhase','branch'],
  P8CP:['inventory-phase-cp','verifyInventoryPhase','branch'],
  P8CQ:['inventory-phase-cq','verifyInventoryPhase','branch'],
  P8CR:['inventory-phase-cr','verifyInventoryPhase','branch'],
  P8CS:['inventory-phase-cs','verifyInventoryPhase','branch'],
  P8CT:['inventory-phase-ct','verifyInventoryPhase','branch'],
  P8CU:['inventory-phase-cu','verifyInventoryPhase','branch'],
  P8CV:['inventory-phase-cv','verifyInventoryPhase','branch']
};
const scopePhase=Object.hasOwn(workflows,phase);
const marker=scopePhase?'roof_phase2a_synthetic':'roof_carrier_estimate_synthetic';
if(process.env.ROOF_BROWSER_SYNTHETIC!==marker)throw Error('Use the marked synthetic browser database');
if(scopePhase)for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const database=new URL(process.env[key]);assert.equal(database.hostname,'127.0.0.1');assert.equal(database.pathname,'/roof_phase2a_test');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:8868';
let app,browser;
try{
  const grants=[...operatingGrants,'claim-collections:read','claim-collections:write','claim-collections:export'],subject='test-user-a';
  const branchIds=/^P8(?:AZ|B[A-O]|C[B-V])$/.test(phase)?[branchAId,branchA2Id]:[branchAId];
  const member=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,
    entityId:tenantAWriter.entityId,branchIds,grants,operator:'browser-test',reason:'Manual insurance estimate fixture'});
  const ctx={...tenantAWriter,subject:member.id,branchIds,grants};
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});await registerWeb(app,path.resolve('../../dist'));
  await app.listen({host:'127.0.0.1',port:8868});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  issuer.control.subject=subject;
  const writerContext=await browser.newContext({timezoneId:'America/Chicago'}),page=await writerContext.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
  await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  if(workflows[phase]?.[2]==='branch'){
    const [moduleName,action]=workflows[phase],workflow=await import('./'+moduleName+'.mjs');
    await workflow[action](page,{phase,db,ctx,issuer});
    assert.deepEqual(errors,[]);return;
  }
  async function officeQueue(sessionPage){
    const tab=await sessionPage.context().newPage();tab.on('pageerror',e=>errors.push(e.message));tab.setDefaultTimeout(15000);
    await tab.goto(origin+'/workspace');await button(tab.getByRole('navigation',{name:'Main navigation'}),'Insurance claims').click();
    await button(tab,'Unanswered carrier requests').click();await sessionPage.bringToFront();
    return tab.getByRole('region',{name:'Unanswered carrier requests',exact:true});
  }
  const newOffice=await officeQueue(page);
  await newOffice.getByText('No unanswered requests match these filters').waitFor();await newOffice.page().close();
  const setup=page.getByRole('region',{name:'First job setup'});
  await button(setup,'Create customer').click();await setup.getByLabel('Customer name').fill('Synthetic estimate customer');
  await button(setup,'Save customer').click();await button(setup,'Create property').waitFor();
  const customerId=await setup.getByLabel('Customer for this job').inputValue();assert.ok(customerId);
  await page.reload();await setup.getByLabel('Customer for this job').waitFor();
  await setup.getByLabel('Customer for this job').selectOption(customerId);
  await button(setup,'Create property').click();assert.equal(await setup.getByLabel('Customer',{exact:true}).inputValue(),customerId);
  await setup.getByLabel('Street address').fill('1 Test Avenue');await setup.getByLabel('City').fill('Austin');
  await setup.getByLabel('ZIP code').fill('78701');await button(setup,'Save property').click();await button(setup,'Create first job').waitFor();
  const propertyId=await setup.getByLabel('Property for this job').inputValue();assert.ok(propertyId);
  await page.reload();await setup.getByLabel('Customer for this job').selectOption(customerId);
  await setup.getByLabel('Property for this job').selectOption(propertyId);await button(setup,'Create first job').click();
  assert.equal(await setup.getByLabel('Customer',{exact:true}).inputValue(),customerId);
  assert.equal(await setup.getByLabel('Property',{exact:true}).inputValue(),propertyId);
  await setup.getByLabel('Job name').fill('Manual estimate job');await setup.getByLabel('Job number').fill('EST-1');
  const [createdJob]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/operating-records/jobs'),
    button(setup,'Save job').click()]);
  assert.equal(createdJob.status(),201,await createdJob.text());
  if(workflows[phase]?.[2]==='job'){
    const [moduleName,action]=workflows[phase],workflow=await import('./'+moduleName+'.mjs');
    await workflow[action](page,{phase,db,ctx,issuer,job:(await createdJob.json()).record,customerId,propertyId});
    assert.deepEqual(errors,[]);return;
  }
  await button(page,'Open this job’s claims').click();await button(page,'New insurance claim').click();
  console.log('Signed-in Chromium started with zero business records, created a customer, resumed after reload, created the property, resumed again, opened the new job and reached manual claim intake.');
  await page.getByLabel('Insurance carrier').fill('Synthetic carrier');await page.getByLabel('Claim reference').fill('LOSS-1');
  const day=new Date().toISOString().slice(0,10);
  const lossAgeDays=['P7IR','P7JK'].includes(phase)?3:1;
  await page.getByLabel('Loss date').fill(new Date(Date.now()-lossAgeDays*86400000).toISOString().slice(0,10));
  const [createdClaim]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/claims'),
    button(page,'Save claim').click()
  ]);
  assert.equal(createdClaim.status(),201,await createdClaim.text());
  if(scopePhase){
    const [moduleName,action]=workflows[phase];
    const workflow=await import('./'+moduleName+'.mjs');
    await workflow[action](page,{phase,db,ctx,issuer,job:(await createdJob.json()).record,claim:(await createdClaim.json()).record,customerId,propertyId});
    assert.deepEqual(errors,[]);
    return;
  }
  const handoff=page.getByRole('region',{name:'Current claim handoff'});
  await button(handoff,'Open claim handoff').click();await handoff.getByText('No supplements entered.').waitFor();
  await handoff.getByText('No held checks entered.').waitFor();
  const panel=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await button(panel,'Open carrier estimate').click();await button(panel,'Enter carrier estimate').click();
  await panel.getByLabel('Carrier estimate reference').fill('EST-100');
  async function fillLine(i,code,desc,amount){
    const line=panel.getByRole('group',{name:'Estimate line '+i,exact:true});
    await line.getByLabel('Line code').fill(code);await line.getByLabel('Line description').fill(desc);await line.getByLabel('Line amount (USD)').fill(amount);
  }
  await fillLine(1,'rf','Replace shingles','1000.09');
  await button(panel,'Add estimate line').click();await fillLine(2,'fl','Flashing','24.02');
  const save=async()=>{
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/carrier-estimate')),button(panel,'Save carrier estimate').click()]);
    return r;
  };
  const first=await save();assert.equal(first.status(),201,await first.text());const endpoint=first.url();
  const event=(await first.json()).event;assert.equal(event.subtotalCents,'102411');
  await button(panel,'Revise carrier estimate').click();await panel.getByLabel('Carrier estimate reference').fill('MY-DRAFT');
  await button(panel,'Remove estimate line 2').click();
  const state=await (await page.request.get(endpoint)).json();
  const {csrfToken}=await (await page.request.get(origin+'/auth/session')).json();
  const peer=await page.request.post(endpoint,{headers:{origin,'x-csrf-token':csrfToken,'idempotency-key':crypto.randomUUID()},data:{
    expectedRevision:state.revision,expectedSha256:state.latest.sha256,claimSha256:state.claimSha256,sourceReference:'SECOND-COPY',
    estimateDate:day,lines:state.latest.lines}});
  assert.equal(peer.status(),201,await peer.text());
  assert.equal((await save()).status(),409);
  await button(panel,'Load current estimate').click();await button(panel,'Keep my entries against revision 2').click();
  assert.equal(await panel.getByLabel('Carrier estimate reference').inputValue(),'MY-DRAFT');
  const last=await save();assert.equal(last.status(),201,await last.text());const revised=(await last.json()).event;
  assert.equal(revised.revision,3);assert.equal(revised.subtotalCents,'100009');
  await button(panel,'View estimate history').click();await panel.getByRole('heading',{name:'Saved estimate versions'}).waitFor();
  assert.equal(await panel.getByRole('heading',{name:'Saved estimate versions'}).locator('..').locator('details').count(),3);assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium saved a new carrier estimate, added and removed lines, retained the draft through a real 409, and verified three source revisions.');
  const comparison=page.getByRole('region',{name:'Claim scope comparison',exact:true});
  await button(comparison,'Compare carrier and contractor scope').click();
  await comparison.getByText('Enter the contractor scope to compare the line amounts.').waitFor();
  const scope=page.getByRole('region',{name:'Contractor scope',exact:true});
  await button(scope,'Open contractor scope').click();await button(scope,'Enter contractor scope').click();
  await scope.getByLabel('Contractor scope reference').fill('BID-25');
  async function scopeLine(i,code,description,amount){
    const row=scope.getByRole('group',{name:'Scope line '+i,exact:true});
    await row.getByLabel('Line code').fill(code);await row.getByLabel('Line description').fill(description);
    await row.getByLabel('Line amount (USD)').fill(amount);
  }
  await scopeLine(1,'RF','Roof scope','1100.11');
  await button(scope,'Add scope line').click();await scopeLine(2,'HOIST','Hoist included','0.00');
  await button(scope,'Save contractor scope').click();
  const table=comparison.getByRole('table');
  await table.waitFor();
  const roofing=table.getByRole('row').filter({has:page.getByRole('rowheader',{name:'RF',exact:true})});
  await roofing.getByRole('cell',{name:'+$100.02',exact:true}).waitFor();
  const hoist=table.getByRole('row').filter({has:page.getByRole('rowheader',{name:'HOIST',exact:true})});
  await hoist.getByRole('cell',{name:'No line',exact:true}).waitFor();await hoist.getByText('Hoist included',{exact:false}).waitFor();
  assert.match(await hoist.innerText(),/\$0\.00/);
  await button(scope,'Revise contractor scope').click();await scope.getByLabel('Contractor scope reference').fill('BID-26');
  await button(scope,'Remove scope line 1').click();
  await button(scope,'Add scope line').click();await scopeLine(2,'FLASH','Replace flashing','45.67');
  await button(scope,'Save contractor scope').click();await comparison.getByText(/BID-26 · revision 2/).waitFor();
  await roofing.getByRole('cell',{name:'Carrier only',exact:true}).waitFor();
  await roofing.getByRole('cell',{name:'−$1000.09',exact:true}).waitFor();assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium saved and revised contractor scope from scratch. The comparison refreshed after each save and distinguished missing and zero amounts, with positive and negative differences.');
  const sheet=page.getByRole('region',{name:'Claim variance worksheet',exact:true});
  await button(sheet,'Open variance worksheet').click();await button(sheet,'Prepare variance worksheet').click();
  for(const [code,disposition,note] of [['HOIST','accept_difference','Included in setup'],['RF','pursue_supplement','Request roofing detail'],['FLASH','pursue_supplement','Request flashing supplement']]){
    const row=sheet.getByRole('group',{name:code,exact:true});
    await row.getByLabel('Disposition').selectOption(disposition);await row.getByLabel('Review note').fill(note);
  }
  await button(sheet,'Submit worksheet for review').click();await sheet.getByText('Awaiting independent approval.').waitFor();
  assert.equal(await button(sheet,'Approve variance worksheet').count(),0);
  const approver='test-user-b';
  await provisionMembership(db.owner,{issuer:issuer.url,subject:approver,tenantId:tenantAWriter.tenantId,
    entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants.filter(g=>g!=='supplements:write'),'claim-collections:read'],operator:'browser-test',reason:'Independent worksheet review'});
  issuer.control.subject=approver;
  const reviewerContext=await browser.newContext(),reviewPage=await reviewerContext.newPage();reviewPage.on('pageerror',e=>errors.push(e.message));reviewPage.setDefaultTimeout(15000);
  await reviewPage.goto(origin+'/workspace');await reviewPage.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await button(reviewPage.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
  await button(reviewPage.locator('article').filter({has:reviewPage.getByText('Manual estimate job',{exact:true})}),'Open job').click();
  await button(reviewPage,'Open this job’s claims').click();await button(reviewPage,'Open claim').click();
  const reviewSheet=reviewPage.getByRole('region',{name:'Claim variance worksheet',exact:true});
  await button(reviewSheet,'Open variance worksheet').click();await reviewSheet.getByText(/Revision 1 · Prepared/).click();
  await reviewSheet.getByText('Request roofing detail',{exact:true}).waitFor();
  await button(reviewSheet,'Approve variance worksheet').click();await reviewSheet.getByText(/Revision 2 · Approved/).waitFor();
  await button(page,'Open supplements in Contracts').click();
  await button(page,'New supplement').click();await page.getByLabel('Supplement title').fill('Flashing supplement');
  await page.getByLabel('Requested amount observed').fill('45.67');await button(page,'Save supplement').click();
  const packagePanel=page.getByRole('region',{name:'Supplement package preview'});
  const summaryAmount=label=>packagePanel.locator('dt').filter({hasText:label}).locator('xpath=following-sibling::dd[1]');
  await button(packagePanel,'Preview supplement package').click();await packagePanel.getByText('No lines linked',{exact:true}).waitFor();
  assert.equal(await summaryAmount('Request remaining to explain').innerText(),'$45.67');
  await packagePanel.getByText('No evidence items have been recorded for this supplement.').waitFor();
  const links=page.getByRole('region',{name:'Supplement worksheet links'});
  await button(links,'Open worksheet links').click();const flashing=links.getByRole('checkbox',{name:/FLASH/});
  await flashing.check();assert.equal(await links.getByRole('checkbox').count(),1);
  await button(links,'Link selected lines to supplement').click();
  await links.getByText('Linked $45.67 of approved lines.').waitFor();
  await links.getByText('No unlinked positive lines marked for supplement remain on this worksheet.').waitFor();
  await packagePanel.getByText('FLASH · $45.67',{exact:true}).waitFor().catch(async error=>{
    throw Error('Linked preview content: '+await packagePanel.innerText(),{cause:error});
  });assert.equal(await summaryAmount('Request remaining to explain').innerText(),'$0.00');
  await button(links,'View linked line history').click();
  const originalHistory=links.getByRole('region',{name:'Linked line history'});
  await originalHistory.getByText(/Link 1 · \$45.67 · FLASH/).click();await button(originalHistory,'Correct this link').click();
  assert.equal(await button(links,'Confirm link correction').isEnabled(),false);
  await links.getByLabel('Reason for correction').fill('Use the separate flashing draft.');
  assert.equal(await button(links,'Confirm link correction').isEnabled(),false);
  await links.getByRole('checkbox',{name:'Confirm release of $45.67 from link 1'}).check();await button(links,'Confirm link correction').click();
  await links.getByText('Released $45.67 from link 1.').waitFor();
  await links.getByText(/Currently linked \$0.00 · Remaining \$45.67/).waitFor();
  await originalHistory.getByText(/Link 1 · \$45.67 · FLASH/).click();await originalHistory.getByText('Use the separate flashing draft.').waitFor();
  await packagePanel.getByText('$45.67 released through 1 correction.').waitFor();
  assert.equal(await summaryAmount('Active reviewed lines').innerText(),'$0.00');
  assert.equal(await button(originalHistory,'Correct this link').count(),0);
  await button(links,'Choose another claim supplement').click();await button(page,'New supplement').click();
  await page.getByLabel('Supplement title').fill('Separate flashing draft');await page.getByLabel('Requested amount observed').fill('45.67');
  await button(page,'Save supplement').click();await button(links,'Open worksheet links').click();await flashing.check();
  await button(links,'Link selected lines to supplement').click();await links.getByText('Linked $45.67 of approved lines.').waitFor();
  await button(packagePanel,'Preview supplement package').click();await packagePanel.getByText('FLASH · $45.67',{exact:true}).waitFor();
  const editions=packagePanel.getByRole('region',{name:'Supplement package editions'});
  await button(editions,'Open saved editions').click();await editions.getByText('No package editions have been saved.').waitFor();
  await editions.getByLabel('Preparer note').fill('Initial flashing package');
  await button(editions,'Save package edition').click();await editions.getByText('Saved package edition 1.').waitFor();
  await button(editions,'Inspect edition 1').click();
  const ownReview=editions.getByRole('region',{name:'Independent edition review'});
  await ownReview.getByText('Another team member must review the edition you prepared.').waitFor();
  assert.equal(await button(ownReview,'Approve package edition').count(),0);
  assert.equal(await button(ownReview,'Prepare carrier cover sheet').count(),0);
  const reviewer='test-package-reviewer',reviewMember=await provisionMembership(db.owner,{issuer:issuer.url,subject:reviewer,tenantId:tenantAWriter.tenantId,
    entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'browser-test',reason:'Independent package reviewer'});
  issuer.control.subject=reviewer;const decisionPage=await browser.newPage();decisionPage.setDefaultTimeout(15000);
  decisionPage.on('pageerror',e=>errors.push(e.message));
  await decisionPage.goto(origin+'/workspace');await decisionPage.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await button(decisionPage.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
  await button(decisionPage,'Open supplements in Contracts').click();
  await button(decisionPage.locator('article').filter({has:decisionPage.getByText('Manual estimate job',{exact:true})}),'Open job').click();
  await button(decisionPage,'Open this job’s claims').click();await button(decisionPage,'Open claim').click();
  await button(decisionPage.locator('article').filter({has:decisionPage.getByText('Separate flashing draft',{exact:true})}),'Open supplement').click();
  const decisionPkg=decisionPage.getByRole('region',{name:'Supplement package preview'});
  await button(decisionPkg,'Preview supplement package').click();const decisionEditions=decisionPkg.getByRole('region',{name:'Supplement package editions'});
  await button(decisionEditions,'Open saved editions').click();await button(decisionEditions,'Inspect edition 1').click();
  const review=decisionEditions.getByRole('region',{name:'Independent edition review'});
  await review.getByLabel('Reviewer reason').waitFor();assert.equal(await button(review,'Return for changes').isEnabled(),false);
  await review.getByLabel('Reviewer reason').fill('Add a flashing field photo before approval.');await button(review,'Return for changes').click();
  await review.getByText('Returned for changes · Edition 1').waitFor();await button(ownReview,'Refresh edition review').click();
  await ownReview.getByText('Add a flashing field photo before approval.').waitFor();await ownReview.getByText(new RegExp(reviewMember.id)).waitFor();
  await button(editions,'Close saved edition').click();
  await button(page,'New evidence item').click();await page.getByLabel('Evidence item title').fill('Flashing field photo');
  await page.getByLabel('Evidence category').fill('Field documentation');await page.getByLabel('Observed evidence status').selectOption('obtained');
  await page.getByLabel('Evidence notes').fill('Photo referenced in crew documentation.');
  const [savedEvidence]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/v1/supplement-evidence')),button(page,'Save evidence item').click()]);
  await packagePanel.getByText('Flashing field photo · Reported obtained',{exact:true}).click();
  await packagePanel.getByText('Photo referenced in crew documentation.').waitFor();
  assert.equal(await summaryAmount('Manually requested').innerText(),'$45.67');assert.equal(await summaryAmount('Request remaining to explain').innerText(),'$0.00');
  console.log('A supplement package preview displayed the new manual request, refreshed through worksheet linking and correction, and then included staff-entered evidence on the correct draft.');
  await editions.getByText('Package source has changed since this edition.').waitFor();await button(editions,'Inspect edition 1').click();
  const inspected=editions.getByRole('region',{name:'Saved edition contents'});
  await inspected.getByText('No evidence items have been recorded for this supplement.').waitFor();
  await button(inspected,'Close saved edition').click();await editions.getByLabel('Preparer note').fill('Reviewed field evidence');
  const extra=savedEvidence.request().postDataJSON();extra.data.title='Independent field record';
  const evidenceResponse=await page.request.post(savedEvidence.url(),{headers:{origin,'x-csrf-token':csrfToken,'idempotency-key':crypto.randomUUID()},data:extra});
  assert.equal(evidenceResponse.status(),201,await evidenceResponse.text());
  await button(editions,'Save package edition').click();await editions.getByText('The package or edition changed. Refresh the preview and editions, then review your note.').waitFor();
  await button(editions,'Refresh saved editions').click();await button(editions,'Use current preview for this note').click();
  assert.equal(await editions.getByLabel('Preparer note').inputValue(),'Reviewed field evidence');
  let committed=false;
  await page.route('**/package-editions',async route=>{
    if(committed||route.request().method()!=='POST'){await route.continue();return;}
    const first=await route.fetch();assert.equal(first.status(),201);committed=true;
    await route.fulfill({status:503,json:{message:'Synthetic lost acknowledgement',error:'TEMPORARY'}});
  });
  await button(editions,'Save package edition').click();await button(editions,'Retry exact edition save').click();
  await editions.getByText('Saved package edition 2.').waitFor();await page.unroute('**/package-editions');
  await button(editions,'Inspect edition 2').click();await inspected.getByText('Independent field record · Reported obtained').waitFor();
  await button(decisionPkg,'Refresh package preview').click();await button(decisionEditions,'Refresh saved editions').click();
  await button(decisionEditions,'Inspect edition 2').click();await review.getByLabel('Reviewer reason').fill('Both field records support the flashing amount.');
  await button(review,'Approve package edition').click();await review.getByText('Approved for internal use · Edition 2').waitFor();
  await button(ownReview,'Refresh edition review').click();await ownReview.getByText('Approved for internal use · Edition 2').waitFor();
  await ownReview.getByText('Both field records support the flashing amount.').waitFor();await ownReview.getByText(new RegExp(reviewMember.id)).waitFor();
  const outbound=()=>withScope(db.pool,ctx,async c=>(await c.query(`SELECT (SELECT count(*) FROM roof_ops.delivery_outbox) AS outbox,
    (SELECT count(*) FROM roof_ops.synthetic_delivery_effect) AS provider,(SELECT count(*) FROM roof_ops.cash_record) AS cash,
    (SELECT count(*) FROM roof_ops.cash_shadow_journal) AS journal`)).rows[0],true);
  const beforeSubmission=await outbound(),submission=ownReview.getByRole('region',{name:'Reported external submissions'});
  const cover=ownReview.getByRole('region',{name:'Carrier cover sheet'}),message='Please review the <em>flashing</em> supplement.\nThank you.';
  const [coverResponse]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/cover-sheet')),button(cover,'Prepare carrier cover sheet').click()]);
  assert.equal(coverResponse.status(),200);
  await cover.getByText('$45.67',{exact:true}).waitFor();await cover.getByLabel('Cover message (optional)').fill(message);
  await page.evaluate(()=>{
    const open=window.open.bind(window);window.printedCovers=[];
    window.open=(...args)=>{const docWindow=open(...args);if(docWindow)docWindow.print=()=>{
      window.printedCovers.push({text:docWindow.document.body.innerText,html:docWindow.document.body.innerHTML,
        controls:docWindow.document.querySelectorAll('nav,button,textarea,script,input,em').length,opener:docWindow.opener!==null});};
      return docWindow;};
  });
  await page.route(coverResponse.url(),route=>route.fulfill({status:503,json:{message:'Temporarily unavailable',error:'TEMPORARY'}}));
  await button(cover,'Print carrier cover sheet').click();await cover.getByRole('alert').waitFor();await page.unroute(coverResponse.url());
  assert.equal(await cover.getByLabel('Cover message (optional)').inputValue(),message);
  assert.equal(await page.evaluate(()=>window.printedCovers.length),0);
  const readyPopup=page.waitForEvent('popup');await button(cover,'Print carrier cover sheet').click();const carrierCopy=await readyPopup;
  await page.waitForFunction(()=>window.printedCovers.length===1);
  const printed=await page.evaluate(()=>window.printedCovers[0]);
  assert.ok(printed.text.includes(message)&&printed.text.includes('Separate flashing draft')&&printed.text.includes('$45.67')&&printed.text.includes('LOSS-1'));
  assert.equal(printed.controls,0);assert.equal(printed.opener,false);
  assert.doesNotMatch(printed.html,/Reviewed field evidence|Both field records|Independent field record|[0-9a-f]{64}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i);
  assert.ok(printed.html.includes('&lt;em&gt;flashing&lt;/em&gt;'));await carrierCopy.close();
  assert.equal((await reviewPage.request.get(coverResponse.url())).status(),200);
  assert.deepEqual(await outbound(),beforeSubmission);
  await button(submission,'Open submission history').click();await submission.getByText('No outside submission has been recorded.').waitFor();
  await button(submission,'Record outside submission').click();
  await submission.getByText('Reporting time zone · America/Chicago').waitFor();
  const localSubmittedDay=await submission.getByLabel('Date submitted').inputValue();assert.match(localSubmittedDay,/^\d{4}-\d{2}-\d{2}$/);
  await submission.getByLabel('Submission channel').selectOption('carrier_portal');
  await submission.getByLabel('Submission recipient').fill('Synthetic carrier portal');
  await submission.getByLabel('Submission confirmation reference').fill('PORTAL-552');
  await submission.getByLabel('Supporting evidence reference').fill('Saved portal receipt 552');
  const [outsideResponse]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/package-submissions')),
    button(submission,'Save external submission record').click()]);
  const outside=(await outsideResponse.json()).event;
  await submission.getByText('External submission recorded for edition 2.').waitFor();
  await submission.getByText(/Carrier portal · Edition 2 · PORTAL-552/).click();
  await submission.getByText('Supporting evidence · Saved portal receipt 552').waitFor();
  await submission.getByText(/Reported date · .*\(America\/Chicago\)/).waitFor();
  assert.equal(await button(submission,'Record outside submission').count(),0);assert.deepEqual(await outbound(),beforeSubmission);
  const correspondence=submission.getByRole('region',{name:'Carrier correspondence'});
  await button(correspondence,'Open correspondence log').click();await correspondence.getByText('No correspondence has been recorded.').waitFor();
  async function recordExchange(action,reference,note,expected,due){
    await button(correspondence,action).click();await correspondence.getByLabel('Correspondence evidence reference').fill(reference);
    await correspondence.getByLabel('Correspondence notes').fill(note);
    if(due)await correspondence.getByLabel('Due date (optional)').fill(due);
    await button(correspondence,'Save correspondence record').click();await correspondence.getByText(expected,{exact:true}).waitFor();
    await correspondence.getByText(reference,{exact:false}).first().waitFor();
  }
  await recordExchange('Record acknowledgment','ACK-10','Portal confirms receipt.','Acknowledgment recorded.');
  await recordExchange('Record information request','REQ-PHOTO','Carrier asked for a new flashing photo.','Information request recorded.',localSubmittedDay);
  await recordExchange('Record information request','REQ-SIZE','Carrier asked for measurements.','Information request recorded.');
  await correspondence.getByRole('heading',{name:'Outstanding requests · 2'}).waitFor();
  const later=structuredClone(extra);later.data.title='Later documentation';
  const updatedEvidence=await page.request.post(savedEvidence.url(),{headers:{origin,'x-csrf-token':csrfToken,'idempotency-key':crypto.randomUUID()},data:later});
  assert.equal(updatedEvidence.status(),201,await updatedEvidence.text());await button(submission,'Refresh submissions').click();
  await button(cover,'Print carrier cover sheet').click();
  await cover.getByText('This edition is no longer current and approved. Open the current approved edition to print.').waitFor();
  assert.equal(await page.evaluate(()=>window.printedCovers.length),1);
  console.log('Verified the approved carrier cover sheet in the isolated print document, literal personalized wording, precise cents, read-only access, retry after failure and stale-edition rejection. Private notes, IDs and hashes stayed out of the printed copy.');
  await submission.getByText('Source has been superseded.').waitFor();
  await recordExchange('Record reply to request 2','REPLY-PHOTO','Crew photo was sent through the existing portal.','Reply recorded.');
  await correspondence.getByText('Resolved request 2 · REQ-PHOTO').waitFor();
  await correspondence.getByRole('heading',{name:'Outstanding requests · 1'}).waitFor();
  assert.equal(await button(correspondence,'Record reply to request 2').count(),0);
  await button(correspondence,'Record reply to request 3').waitFor();
  await recordExchange('Record information request','REQ-OFFICE','Carrier wants a dated invoice.','Information request recorded.',localSubmittedDay);
  for(const suffix of ['A','B','C','D'])await recordExchange('Record information request','REQ-'+suffix,'Additional requested detail '+suffix,'Information request recorded.');
  const office=await officeQueue(page);
  await office.getByLabel('Requests per page').selectOption('5');await office.getByText('Page 1 · 5 requests').waitFor();
  await button(office,'Next requests').click();await office.getByText('Page 2 · 1 request').waitFor();await button(office,'Previous requests').click();
  await office.getByLabel('Request due date').selectOption('through');await office.getByLabel('Due through',{exact:true}).fill(localSubmittedDay);
  const officeItem=office.getByRole('article',{name:'Request REQ-OFFICE',exact:true});
  await officeItem.getByText('Synthetic carrier · Claim LOSS-1').waitFor();
  await officeItem.getByText('Submission PORTAL-552 · Edition 2 · Active').waitFor();
  const determination=submission.getByRole('region',{name:'Carrier determinations'});
  await button(determination,'Open determination register').click();
  await determination.getByText('No carrier determination has been recorded for this submission.').waitFor();
  async function recordDetermination(revision,kind,amount,reference,details,replacement){
    await button(determination,revision===1?'Record carrier determination':'Replace carrier determination').click();
    await determination.getByLabel('Carrier decision').selectOption(kind);
    const field=determination.getByLabel('Total approved on this determination (USD)');
    if(kind==='partial_approval')await field.fill(amount);else assert.equal(await field.inputValue(),amount);
    await determination.getByLabel('Determination evidence reference').fill(reference);await determination.getByLabel('Determination details').fill(details);
    if(replacement)await determination.getByLabel('Reason for replacement').fill(replacement);
    await button(determination,'Save carrier determination').click();await determination.getByText('Determination revision '+revision+' recorded.').waitFor();
    await determination.getByText('Current carrier-approved total $'+amount,{exact:true}).waitFor();
  }
  await recordDetermination(1,'partial_approval','20.01','DEC-1','Carrier approved part of the submitted request.');
  await recordDetermination(2,'full_approval','45.67','DEC-2','The carrier approved the full request.','Revised carrier decision received.');
  const statusCard=submission.getByRole('region',{name:'Submission status',exact:true});
  await statusCard.getByText('Submission is active',{exact:true}).waitFor();
  async function recordStatus(action,confirm,reference,reason,expected){
    await button(statusCard,action).click();
    await statusCard.getByLabel('Status change evidence reference').fill(reference);await statusCard.getByLabel('Reason for status change').fill(reason);
    assert.equal(await button(statusCard,confirm).isDisabled(),true);
    await statusCard.getByRole('checkbox').check();await button(statusCard,confirm).click();
    await statusCard.getByText('Submission is '+expected,{exact:true}).waitFor();
    await determination.getByText('Current carrier-approved total $45.67',{exact:true}).waitFor();assert.deepEqual(await outbound(),beforeSubmission);
  }
  await recordStatus('Record withdrawal','Confirm withdrawal','WITHDRAW-22','Carrier portal confirms this edition was withdrawn.','withdrawn');
  await button(office,'Refresh carrier requests').click();await office.getByText('No unanswered requests match these filters').waitFor();
  await office.getByLabel('Submission status').selectOption('withdrawn');await officeItem.getByText('Submission PORTAL-552 · Edition 2 · Withdrawn').waitFor();
  assert.equal(await button(statusCard,'Record withdrawal').count(),0);
  await recordStatus('Record reinstatement','Confirm reinstatement','REINSTATE-22','Portal restored the original submission.','active');
  await office.getByLabel('Submission status').selectOption('all');await officeItem.getByText('Submission PORTAL-552 · Edition 2 · Active').waitFor();
  await button(officeItem,'Inspect request').click();
  const focused=officeItem.getByRole('region',{name:'Selected information request'});
  await button(focused,'Record reply to request 5').click();await focused.getByLabel('Correspondence evidence reference').fill('OFFICE-REPLY');
  await focused.getByLabel('Correspondence notes').fill('The dated invoice was provided through the portal.');
  await button(focused,'Save correspondence record').click();await office.getByText('Reply recorded for REQ-OFFICE. The queue has been refreshed.').waitFor();
  await office.getByText('No unanswered requests match these filters').waitFor();
  await office.getByLabel('Request due date').selectOption('undated');await office.getByText('Page 1 · 5 requests').waitFor();
  await office.page().close();
  await button(correspondence,'Refresh correspondence log').click();await correspondence.getByText('Resolved request 5 · REQ-OFFICE').waitFor();
  for(const [i,suffix] of ['A','B','C','D'].entries())await recordExchange('Record reply to request '+(6+i),'CLOSE-'+suffix,'Extra material delivered.','Reply recorded.');
  console.log('The office carrier request queue handled a new empty workspace, filtered withdrawn and undated requests, paginated six records, and recorded a reply on exactly the selected submission.');
  await button(statusCard,'View status history').click();
  const statusHistory=statusCard.getByRole('region',{name:'Submission status history'});
  await statusHistory.getByText(/Withdrawal · .*Revision 1/).click();await statusHistory.getByText('Evidence · WITHDRAW-22').waitFor();
  await statusHistory.getByText(/Reinstatement · .*Revision 2/).click();await statusHistory.getByText('Evidence · REINSTATE-22').waitFor();
  console.log('Confirmed withdrawal and reinstatement of the submitted edition. Its carrier determination remained $45.67, both reasons and sources remained readable, and financial and outbound counts stayed unchanged.');
  await recordDetermination(3,'denial','0.00','DEC-3','The carrier withdrew approval.','Corrected determination letter received.');
  await button(determination,'View determination history').click();
  const determinationHistory=determination.getByRole('region',{name:'Determination history'});
  await determinationHistory.getByText('Replaced · revision 1 · Partial approval · $20.01').waitFor();
  await determinationHistory.getByText('Replaced · revision 2 · Full approval · $45.67').waitFor();
  await determinationHistory.getByText('Current · revision 3 · Denial · $0.00').click();await determinationHistory.getByText('Reason for replacement · Corrected determination letter received.').waitFor();
  assert.deepEqual(await outbound(),beforeSubmission);
  console.log('Documented a partial carrier approval, a replacement full approval, and a corrected denial. Only the latest $0.00 counted as current, earlier totals and reasons remained inspectable, and outbound/cash/journal counts stayed unchanged.');
  console.log('Recorded a carrier acknowledgment and two information requests, then linked a reply to just request 2 on a superseded submission. Request 3 stayed open; delivery, provider and accounting counts stayed unchanged.');
  console.log('Recorded a previously made portal submission on approved edition 2, with recipient, dated America/Chicago reference and receipt evidence. A second entry was unavailable and delivery, provider and accounting counts stayed unchanged.');
  await button(decisionEditions,'Inspect edition 1').click();await review.getByText(/Edition 1 has been superseded/).waitFor();
  await review.getByText('Returned for changes · Edition 1').waitFor();
  console.log('Independent reviewer returned edition 1, then approved edition 2 after evidence was added. The preparer could see the reviewer and both reasons; the superseded original retained its decision.');
  await button(inspected,'Close saved edition').click();
  console.log('Verified immutable edition 1, stale-preview conflict with draft note recovery, and an exact retry after edition 2 committed without its acknowledgement.');
  console.log('Correcting an original link required a reason and explicit confirmation. Its full amount was released, the reason remained in original history, and the same code linked to a second draft.');
  await button(scope,'Revise contractor scope').click();await scope.getByLabel('Contractor scope reference').fill('BID-27');
  await button(scope,'Save contractor scope').click();await sheet.getByText('The saved worksheet uses earlier source revisions.').waitFor();
  await button(sheet,'View worksheet history').click();
  await sheet.getByRole('region',{name:'Saved worksheet revisions'}).waitFor();
  assert.equal(await sheet.getByRole('region',{name:'Saved worksheet revisions'}).locator('details').count(),2);
  assert.deepEqual(errors,[]);console.log('Two independently signed-in Chromium sessions prepared and approved line decisions. A later contractor revision marked the approval stale and both worksheet revisions remained available.');
  await button(links,'Refresh worksheet links').click();await links.getByText(/Worksheet revision 2 · approved · superseded/).waitFor();
  await button(links,'View linked line history').click();const linkHistory=links.getByRole('region',{name:'Linked line history'});
  await linkHistory.getByText(/Link 1 · \$45.67 · FLASH/).click();
  await linkHistory.getByText(/Worksheet revision 2 \(superseded\)/).waitFor();
  assert.deepEqual(errors,[]);console.log('A manual same-claim draft linked the approved positive flashing amount exactly once. The superseded worksheet evidence remained readable.');
  const statement=page.getByRole('region',{name:'Carrier settlement statement',exact:true});
  await button(statement,'Open carrier settlement statement').click();await button(statement,'Enter carrier settlement statement').click();
  await statement.getByLabel('Statement source reference').fill('SET-10');await statement.getByLabel('Statement date').fill(day);
  await statement.getByLabel('Stated prior payments').fill('0');await button(statement,'Save settlement statement').click();
  await statement.getByText(/Revision 1 · SET-10/).click();
  assert.equal(await statement.locator('dd').filter({hasText:'Not stated'}).count(),5);
  assert.equal(await statement.locator('dd').filter({hasText:'$0.00'}).count(),1);
  await button(statement,'Revise settlement statement').click();
  assert.equal(await statement.getByLabel('Deductible').inputValue(),'');assert.equal(await statement.getByLabel('Stated prior payments').inputValue(),'0.00');
  await statement.getByLabel('Replacement cost value (RCV)').fill('12500.01');await statement.getByLabel('Stated actual cash value (ACV)').fill('11700.00');
  await statement.getByLabel('Recoverable depreciation',{exact:true}).fill('700');await statement.getByLabel('Nonrecoverable depreciation').fill('100');
  await statement.getByText(/above the stated ACV/).waitFor();await button(statement,'Save settlement statement').click();
  await statement.getByText(/Revision 2 · SET-10/).waitFor();await button(statement,'Revise settlement statement').click();
  await statement.getByLabel('Stated actual cash value (ACV)').fill('11700.01');
  await statement.getByText('RCV less both depreciation amounts matches the stated ACV.').waitFor();
  await button(statement,'Save settlement statement').click();await statement.getByText(/Revision 3 · SET-10/).waitFor();
  await button(statement,'View statement history').click();const archive=statement.getByRole('heading',{name:'Saved statement versions'}).locator('..');
  await archive.waitFor();assert.equal(await archive.locator('details').count(),3);
  assert.deepEqual(errors,[]);console.log('Signed-in Chromium keyed three carrier statement revisions, kept unknown and recorded zero distinct, and displayed first a one-cent mismatch and then an exact ACV tie.');
  const cashState=()=>withScope(db.pool,ctx,async c=>(await c.query(`SELECT (SELECT count(*) FROM roof_ops.cash_record) AS cash,
    (SELECT count(*) FROM roof_ops.cash_shadow_journal) AS journals,(SELECT count(*) FROM roof_ops.bank_preparation_record) AS bank`)).rows[0],true);
  const beforeCash=await cashState(),checks=page.getByRole('region',{name:'Mortgage and joint checks'});
  const readOnlyChecks=reviewPage.getByRole('region',{name:'Mortgage and joint checks'});
  await button(readOnlyChecks,'Open check register').click();await readOnlyChecks.getByText('No held checks have been recorded on this claim.').waitFor();
  assert.equal(await button(readOnlyChecks,'Record held check').count(),0);
  await button(checks,'Open check register').click();await checks.getByText('No held checks have been recorded on this claim.').waitFor();
  await button(checks,'Record held check').click();await checks.getByLabel('Check type').selectOption('joint_check');
  await checks.getByLabel('Check reference').fill('joint-100');await checks.getByLabel('Check holder').fill('Synthetic mortgage bank');
  await checks.getByLabel('Source reference').fill('Carrier check notice');await checks.getByLabel('Check date').fill(day);
  await checks.getByLabel('Check amount (USD)').fill('1500.01');await button(checks,'Save held check').click();
  await checks.getByText('Held check recorded.').waitFor();
  async function release(ref,amount,balance){
    await button(checks,'Record check release').click();await checks.getByLabel('Release reference').fill(ref);
    await checks.getByLabel('Source reference').fill('Mortgage bank '+ref);await checks.getByLabel('Release date').fill(day);
    if(amount)await checks.getByLabel('Released amount (USD)').fill(amount);else await button(checks,'Use remaining hold').click();
    await button(checks,'Save reported release').click();await checks.getByText(balance,{exact:true}).waitFor();
  }
  await release('partial-1','100','Original $1500.01 · Released $100.00 · Remaining $1400.01');
  await release('partial-2','400.01','Original $1500.01 · Released $500.01 · Remaining $1000.00');
  await release('final',null,'Original $1500.01 · Released $1500.01 · Remaining $0.00');
  assert.equal(await button(checks,'Record check release').count(),0);await button(checks,'View check history').click();
  const holds=checks.getByRole('region',{name:'Check history'});await holds.waitFor();assert.equal(await holds.locator('li').count(),4);
  assert.deepEqual(await cashState(),beforeCash);assert.deepEqual(errors,[]);
  console.log('A signed-in user recorded a joint check, two partial releases and a final release. All four history entries remained readable and cash, bank preparation and shadow journal counts stayed unchanged.');
  await button(handoff,'Download reviewed handoff').click();
  await handoff.getByText('The claim changed since this preview. Refresh the handoff before downloading.').waitFor();
  assert.equal(await button(handoff,'Download reviewed handoff').isEnabled(),false);await button(handoff,'Refresh claim handoff').click();
  await handoff.getByText(/Reported released \$1500.01 · Remaining held \$0.00/).waitFor();
  await handoff.getByText(/Separate flashing draft · draft/).click();await handoff.getByText(/FLASH · \$45.67 · Worksheet revision 2/).waitFor();
  const workflowHandoff=handoff.getByRole('region',{name:'Submission PORTAL-552',exact:true});
  await handoff.getByText('Package next step · Prepare a new edition').waitFor();
  await workflowHandoff.getByText('Current carrier decision · Denial · $0.00').waitFor();
  await workflowHandoff.getByText('Unanswered requests · 1').waitFor();await workflowHandoff.getByText(/Latest status change · Reinstatement/).waitFor();
  await handoff.getByText('Earlier package editions · 1').click();await handoff.getByText('Saved edition 1',{exact:true}).click();
  await handoff.getByText('Independent review · Returned for changes').waitFor();
  const threadEndpoint=outsideResponse.url()+'/'+outside.id+'/correspondence',thread=await (await page.request.get(threadEndpoint)).json();
  const newQuestion=await page.request.post(threadEndpoint,{headers:{origin,'x-csrf-token':csrfToken,'idempotency-key':crypto.randomUUID()},data:{
    expectedRevision:thread.revision,expectedSha256:thread.latestSha256,submissionSha256:outside.sha256,kind:'information_request',observedDate:localSubmittedDay,
    dueDate:localSubmittedDay,sourceReference:'REQ-HANDOFF',note:'Confirm the requested permit reference.',requestId:null}});
  assert.equal(newQuestion.status(),201,await newQuestion.text());
  const [staleHandoff]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/handoff/export')),
    button(handoff,'Download reviewed handoff').click()]);assert.equal(staleHandoff.status(),409);
  await handoff.getByText('The claim changed since this preview. Refresh the handoff before downloading.').waitFor();
  await button(handoff,'Refresh claim handoff').click();await handoff.getByText(/Separate flashing draft · draft/).click();
  await workflowHandoff.getByText('Unanswered requests · 2').waitFor();
  await workflowHandoff.getByText('REQ-HANDOFF · Received '+localSubmittedDay+' · Due '+localSubmittedDay).waitFor();
  await workflowHandoff.getByText('Confirm the requested permit reference.',{exact:true}).waitFor();
  const [file,exportResponse]=await Promise.all([page.waitForEvent('download'),
    page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/handoff/export')),button(handoff,'Download reviewed handoff').click()]);
  const parts=[];for await(const part of await file.createReadStream())parts.push(part);
  const bytes=Buffer.concat(parts),bundle=JSON.parse(bytes.toString('utf8')),headers=exportResponse.headers();
  assert.equal(file.suggestedFilename(),'roofus-claim-handoff-'+bundle.exportId+'.json');
  assert.equal(headers['x-content-sha256'],createHash('sha256').update(bytes).digest('hex'));assert.equal(headers['x-snapshot-sha256'],bundle.snapshotSha256);
  assert.equal(bundle.report.heldChecks.releasedCents,'150001');assert.equal(bundle.report.supplements.activeLinkedCents,'4567');assert.equal(bundle.report.financialEffect,'none');
  const auditedWorkflow=bundle.report.supplements.items.find(s=>s.id===outside.supplementId).workflow;
  assert.equal(auditedWorkflow.nextAction,'prepare_new_edition');assert.equal(auditedWorkflow.editions.length,2);
  const auditedThread=auditedWorkflow.submissions.find(s=>s.id===outside.id);
  assert.equal(auditedThread.approvedCents,'0');assert.equal(auditedThread.latestDetermination.decision,'denial');assert.equal(auditedThread.requestedCents,'4567');
  assert.deepEqual(auditedThread.determinations.map(d=>d.approvedCents),['2001','4567','0']);
  assert.deepEqual(auditedThread.openRequests.map(r=>r.sourceReference),['REQ-HANDOFF','REQ-SIZE']);assert.equal(auditedThread.status,'active');
  assert.equal(auditedThread.nextAction,'reply_to_carrier');assert.deepEqual(auditedThread.lifecycle.map(e=>e.action),['withdraw','reinstate']);
  assert.equal(auditedThread.openRequests[0].note,'Confirm the requested permit reference.');
  const audit=await withScope(db.owner,ctx,async c=>(await c.query('SELECT snapshot_sha256,sha256,bytes FROM roof_ops.claim_handoff_export_audit WHERE export_id=$1',[bundle.exportId])).rows[0],true);
  assert.equal(audit.snapshot_sha256,bundle.snapshotSha256);assert.equal(audit.sha256,headers['x-content-sha256']);assert.equal(Number(audit.bytes),bytes.length);
  console.log('The audited claim handoff retained both editions, outstanding carrier requests and due dates, status history and the current $0.00 denial. A correspondence-only change blocked stale export before the refreshed JSON was downloaded and byte-verified.');
  const readOnlyHandoff=reviewPage.getByRole('region',{name:'Current claim handoff'});
  await button(readOnlyHandoff,'Open claim handoff').click();await readOnlyHandoff.getByText(/Reported released \$1500.01/).waitFor();
  assert.equal(await button(readOnlyHandoff,'Download reviewed handoff').count(),0);assert.deepEqual(errors,[]);
  await button(reviewPage,'Open supplements in Contracts').click();
  await button(reviewPage,'Refresh supplements').click();
  const targetDraft=reviewPage.locator('article').filter({has:reviewPage.getByText('Separate flashing draft',{exact:true})});
  await button(targetDraft,'Open supplement').click();const readPackage=reviewPage.getByRole('region',{name:'Supplement package preview'});
  await button(readPackage,'Preview supplement package').click();const readEditions=readPackage.getByRole('region',{name:'Supplement package editions'});
  await button(readEditions,'Open saved editions').click();await button(readEditions,'Inspect edition 1').click();
  await readEditions.getByRole('region',{name:'Saved edition contents'}).getByText('No evidence items have been recorded for this supplement.').waitFor();
  const readSubmissions=readEditions.getByRole('region',{name:'Reported external submissions'});
  await button(readSubmissions,'Open submission history').click();await readSubmissions.getByText(/Carrier portal · Edition 2 · PORTAL-552/).click();
  await readSubmissions.getByText('Source has been superseded.').waitFor();assert.equal(await button(readSubmissions,'Record outside submission').count(),0);
  const readLog=readSubmissions.getByRole('region',{name:'Carrier correspondence'});await button(readLog,'Open correspondence log').click();
  await readLog.getByText('Resolved request 2 · REQ-PHOTO').waitFor();await readLog.getByRole('heading',{name:'Outstanding requests · 2'}).waitFor();
  assert.equal(await button(readLog,'Record acknowledgment').count(),0);
  const readDecision=readSubmissions.getByRole('region',{name:'Carrier determinations'});await button(readDecision,'Open determination register').click();
  await readDecision.getByText('Current carrier-approved total $0.00',{exact:true}).waitFor();assert.equal(await button(readDecision,'Replace carrier determination').count(),0);
  const readStatus=readSubmissions.getByRole('region',{name:'Submission status',exact:true});
  await readStatus.getByText('Submission is active',{exact:true}).waitFor();assert.equal(await button(readStatus,'Record withdrawal').count(),0);
  await button(readStatus,'View status history').click();await readStatus.getByRole('region',{name:'Submission status history'}).getByText(/Reinstatement · .*Revision 2/).waitFor();
  const readOffice=await officeQueue(reviewPage),readOfficeItem=readOffice.getByRole('article',{name:'Request REQ-SIZE',exact:true});
  await button(readOfficeItem,'Inspect request').click();
  const inspectOnly=readOfficeItem.getByRole('region',{name:'Selected information request'});
  await inspectOnly.getByText('REQ-SIZE',{exact:true}).waitFor();assert.equal(await button(inspectOnly,'Record reply to request 3').count(),0);
  assert.equal(await button(readEditions,'Save package edition').count(),0);assert.deepEqual(errors,[]);
  console.log('A second signed-in user with supplement read access inspected a saved edition without access to edition creation.');
  console.log('Verified empty and populated claim handoffs in Chromium. An old preview was rejected; the refreshed JSON download matched its exact byte digest and source snapshot. The read-only user could inspect the handoff without an export button.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
}
await verify();
if(process.argv[2]==='P7KB'){
  // This full regression uses the same marked disposable database after the job workflow has closed.
  process.env.ROOF_BROWSER_SYNTHETIC='roof_wip_synthetic';
  await import('./verify-wip-workflows.mjs');
  console.log('P7KB signed-in Chromium built an $80,000 six-category forecast from $32,000 of actual cost, $3,000 outstanding on a verified order and $45,000 of future labor. Two users also prepared and approved the converted-contract forecast, earned review and billing reconciliation, and downloaded the verified legacy pack.');
}
