import {collectionObservationsManifest,scopedCollectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {supplementEvidenceManifest,scopedSupplementEvidenceManifest} from '../src/supplement-evidence/manifest.js';
import {supplementsManifest,scopedSupplementsManifest} from '../src/supplements/manifest.js';
import {claimsManifest,scopedClaimsManifest} from '../src/claims/manifest.js';
import {bankAdjustmentShadowManifest,scopedBankAdjustmentShadowManifest} from '../src/bank-adjustment-shadow/manifest.js';
import {jobIdentityManifest,scopedJobIdentityManifest} from '../src/job-identity/manifest.js';
import {bankAdjustmentManifest,scopedBankAdjustmentManifest} from '../src/bank-adjustments/manifest.js';
import {bankReviewManifest,scopedBankReviewManifest} from '../src/bank-reviews/manifest.js';
import {bankPreparationManifest,scopedBankPreparationManifest} from '../src/bank-preparation/manifest.js';
import {vendorStatementManifest,scopedVendorStatementManifest} from '../src/vendor-statements/manifest.js';
import {statementManifest,scopedStatementManifest} from '../src/statements/manifest.js';
import {openingManifest,scopedOpeningManifest} from '../src/openings/manifest.js';
import {disbursementManifest,scopedDisbursementManifest} from '../src/disbursements/manifest.js';
import {disbursementShadowManifest,scopedDisbursementShadowManifest} from '../src/disbursement-shadow/manifest.js';
import {cashShadowManifest,scopedCashShadowManifest} from '../src/cash-shadow/manifest.js';
import {cashManifest,scopedCashManifest} from '../src/cash/manifest.js';
import {arShadowManifest,scopedArShadowManifest} from '../src/ar-shadow/manifest.js';
import {billingManifest,scopedBillingManifest} from '../src/billing/manifest.js';
import {shadowManifest,scopedShadowManifest} from '../src/shadow/manifest.js';
import {payableManifest,scopedPayableManifest} from '../src/payables/manifest.js';
import {financeManifest,scopedFinanceManifest} from '../src/finance/manifest.js';
import {handoffManifest,scopedHandoffManifest} from '../src/handoff/manifest.js';
import {costManifest,scopedCostManifest} from '../src/job-costs/manifest.js';
import {completionManifest,scopedCompletionManifest} from '../src/completion/manifest.js';
import {fieldManifest,scopedFieldManifest} from '../src/field/manifest.js';
import {productionManifest,scopedProductionManifest} from '../src/production/manifest.js';
import {caseManifest,scopedCaseManifest} from '../src/delivery-resolution/manifest.js';
import {materialReceiptManifest,scopedMaterialReceiptManifest} from '../src/material-receipts/manifest.js';
import {issuanceManifest,scopedIssuanceManifest,recoverIssueLeases} from '../src/purchasing/issuance-manifest.js';
import {purchasingManifest,scopedPurchasingManifest} from '../src/purchasing/service.js';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import type {RequestContext} from '../src/auth/context.js';
import type {CreateRequest} from '../src/domain/records.js';
import {createRecord} from '../src/commands/receipt.js';
import {exportDevelopment,exportScopedRecords} from './export-development.js';
import {withScope} from '../src/db/scope.js';
import {documentManifest,scopedDocumentManifest} from '../src/documents/manifest.js';
import {crmManifest,scopedCrmManifest} from '../src/crm/service.js';
import {inspectionManifest,scopedInspectionManifest} from '../src/inspections/service.js';
import {estimateManifest,scopedEstimateManifest} from '../src/estimates/service.js';
import {proposalManifest,scopedProposalManifest} from '../src/proposals/service.js';
import {deliveryManifest,scopedDeliveryManifest} from '../src/deliveries/service.js';
import {takeoffManifest,scopedTakeoffManifest} from '../src/takeoffs/service.js';
import {extractionManifest,scopedExtractionManifest,recoverExtractionLeases} from '../src/extraction/manifest.js';
import {processingManifest,scopedProcessingManifest,recoverProcessingLeases} from '../src/takeoffs/processing.js';
import {contractManifest,scopedContractManifest} from '../src/contracts/service.js';
// This helper only runs against the marked synthetic cluster. Callers must
// choose whether they are explicitly verifying collection observations; the
// legacy subset is reported as partial and never as full recovery coverage.
export type CollectionCoverage={mode:'full';context:RequestContext}|{mode:'legacy_not_checked'};
export async function verifyRestore({context,request,replaceSyntheticSchema=false,replayContext=context,collectionCoverage}:{context:RequestContext;request:CreateRequest;replaceSyntheticSchema?:boolean;replayContext?:RequestContext;collectionCoverage:CollectionCoverage}){
  if(!collectionCoverage||!['full','legacy_not_checked'].includes(collectionCoverage.mode)||
     Object.keys(collectionCoverage).sort().join(',')!==(collectionCoverage.mode==='full'?'context,mode':'mode'))throw Error('Explicit collection recovery coverage required');
  const collectionContext=collectionCoverage.mode==='full'?collectionCoverage.context:null;
  if(collectionCoverage.mode==='full'){
    const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&new Set(a.map(x=>x.toLowerCase())).size===a.length&&new Set(b.map(x=>x.toLowerCase())).size===b.length&&JSON.stringify(a.map(x=>x.toLowerCase()).sort())===JSON.stringify(b.map(x=>x.toLowerCase()).sort());
    if(!collectionContext||typeof collectionContext.tenantId!=='string'||typeof collectionContext.entityId!=='string'||!Array.isArray(collectionContext.branchIds)||!Array.isArray(context.branchIds)||!context.branchIds.length||!collectionContext.branchIds.every(x=>typeof x==='string')||!context.branchIds.every(x=>typeof x==='string')||collectionContext.tenantId.toLowerCase()!==context.tenantId.toLowerCase()||collectionContext.entityId.toLowerCase()!==context.entityId.toLowerCase()||!same(collectionContext.branchIds,context.branchIds))throw Error('Collection recovery requires the exact exported tenant, entity and nonempty branch scope');
  }
  if(replayContext.tenantId!==context.tenantId||replayContext.entityId!==context.entityId||replayContext.branchIds.some(id=>!context.branchIds.includes(id)))throw Error('Recovery replay must remain inside the exported entity/branch scope');
  const cfg=databaseEnvironment();if(!cfg.testDatabase)throw Error('Dedicated synthetic source database required');
  const source=new URL(cfg.migrationUrl),restoreName=cfg.restoreName;
  const localPort=process.env.ROOF_LOCAL_TEST_PORT??'55439';
  if(!/^[1-9]\d{3,4}$/.test(localPort)||Number(localPort)>65535||source.hostname!=='127.0.0.1'||source.port!==localPort||source.pathname!=='/'+cfg.testName)throw Error('Recovery helper is restricted to the explicitly configured workspace-only synthetic cluster');
  const local=resolve(dirname(fileURLToPath(import.meta.url)),'../../.local');
  await readFile(resolve(local,'SYNTHETIC-ONLY'),'utf8');
  const secrets=JSON.parse(await readFile(resolve(local,'admin.json'),'utf8')) as {password:string};
  const admin=new Pool({host:'127.0.0.1',port:Number(localPort),user:'postgres',password:secrets.password,database:restoreName});
  const sourcePool=new Pool({connectionString:cfg.databaseUrl});
  const restoreRuntime=new URL(cfg.databaseUrl);restoreRuntime.pathname='/'+restoreName;
  const restoredPool=new Pool({connectionString:restoreRuntime.href});
  const started=performance.now();
  try{
    const marker=(await admin.query("SELECT current_database() AS name,pg_get_userbyid(datdba) AS owner,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];
    if(marker?.name!==restoreName||marker?.owner!=='roof_ops_owner'||marker?.marker!==cfg.restoreMarker)throw Error('Restore target identity/owner/marker mismatch');
    const exists=(await admin.query("SELECT 1 FROM pg_namespace WHERE nspname='roof_ops'")).rowCount;
    if(exists&&!replaceSyntheticSchema)throw Error('Restore target is not empty; explicit synthetic-schema replacement required');
    const archive=resolve(local,'synthetic-restore.dump'),bin=process.env.ROOF_PG_BIN??resolve(local,'postgres/bin'),exe=process.platform==='win32'?'.exe':'';
    const env={...process.env,PGPASSWORD:secrets.password};
    const common=['-h','127.0.0.1','-p',localPort,'-U','postgres'];
    // Both manifests and pg_dump observe one exported repeatable-read snapshot.
    const {collectionsBefore,evidenceBefore,supplementsBefore,claimsBefore,jobIdentityBefore,bankAdjustmentShadowBefore,bankAdjustmentBefore,bankReviewBefore,bankPreparationBefore,vendorStatementBefore,disbursementShadowBefore,disbursementBefore,openingBefore,before,documentsBefore,crmBefore,inspectionsBefore,estimatesBefore,proposalsBefore,deliveriesBefore,contractsBefore,takeoffsBefore,processingBefore,extractionBefore,purchasingBefore,issuanceBefore,materialReceiptsBefore,casesBefore,productionBefore,fieldBefore,completionBefore,costBefore,handoffBefore,financeBefore,payableBefore,shadowBefore,billingBefore,arShadowBefore,cashBefore,cashShadowBefore,statementBefore}=await withScope(sourcePool,context,async c=>{
      const snapshot=(await c.query('SELECT pg_export_snapshot() AS id')).rows[0].id as string;
      const collectionsBefore=collectionContext?await scopedCollectionObservationsManifest(c,collectionContext):null;
      const evidenceBefore=await scopedSupplementEvidenceManifest(c,context);
      const supplementsBefore=await scopedSupplementsManifest(c,context);
      const claimsBefore=await scopedClaimsManifest(c,context);
      const jobIdentityBefore=await scopedJobIdentityManifest(c,context);
      const before=await exportScopedRecords(c,context),documentsBefore=await scopedDocumentManifest(c,context);
      const crmBefore=await scopedCrmManifest(c,context);
      const inspectionsBefore=await scopedInspectionManifest(c,context);
      const estimatesBefore=await scopedEstimateManifest(c,context);
      const proposalsBefore=await scopedProposalManifest(c,context);
      const deliveriesBefore=await scopedDeliveryManifest(c,context);
      const contractsBefore=await scopedContractManifest(c,context);
      const takeoffsBefore=await scopedTakeoffManifest(c,context);
      const processingBefore=await scopedProcessingManifest(c,context);
      const extractionBefore=await scopedExtractionManifest(c,context);
      const purchasingBefore=await scopedPurchasingManifest(c,context);
      const issuanceBefore=await scopedIssuanceManifest(c,context);
      const completionBefore=await scopedCompletionManifest(c,context);
      const costBefore=await scopedCostManifest(c,context);
      const handoffBefore=await scopedHandoffManifest(c,context);
      const financeBefore=await scopedFinanceManifest(c,context);
      const payableBefore=await scopedPayableManifest(c,context);
      const shadowBefore=await scopedShadowManifest(c,context);
      const billingBefore=await scopedBillingManifest(c,context);
      const arShadowBefore=await scopedArShadowManifest(c,context);
      const cashBefore=await scopedCashManifest(c,context);
      const cashShadowBefore=await scopedCashShadowManifest(c,context);
      const statementBefore=await scopedStatementManifest(c,context);
      const vendorStatementBefore=await scopedVendorStatementManifest(c,context);
      const bankPreparationBefore=await scopedBankPreparationManifest(c,context);
      const bankReviewBefore=await scopedBankReviewManifest(c,context);
      const bankAdjustmentBefore=await scopedBankAdjustmentManifest(c,context);
      const bankAdjustmentShadowBefore=await scopedBankAdjustmentShadowManifest(c,context);
      const openingBefore=await scopedOpeningManifest(c,context);
      const disbursementBefore=await scopedDisbursementManifest(c,context);
      const disbursementShadowBefore=await scopedDisbursementShadowManifest(c,context);
      const fieldBefore=await scopedFieldManifest(c,context);
      const productionBefore=await scopedProductionManifest(c,context);
      const casesBefore=await scopedCaseManifest(c,context);
      const materialReceiptsBefore=await scopedMaterialReceiptManifest(c,context);
      execFileSync(resolve(bin,'pg_dump'+exe),[...common,'-d',cfg.testName,'-n','roof_ops','--snapshot',snapshot,'-Fc','-f',archive],{env,stdio:'pipe',timeout:60000});
      return {collectionsBefore,evidenceBefore,supplementsBefore,claimsBefore,jobIdentityBefore,bankAdjustmentShadowBefore,bankAdjustmentBefore,bankReviewBefore,bankPreparationBefore,vendorStatementBefore,disbursementShadowBefore,disbursementBefore,openingBefore,before,documentsBefore,crmBefore,inspectionsBefore,estimatesBefore,proposalsBefore,deliveriesBefore,contractsBefore,takeoffsBefore,processingBefore,extractionBefore,purchasingBefore,issuanceBefore,materialReceiptsBefore,casesBefore,productionBefore,fieldBefore,completionBefore,costBefore,handoffBefore,financeBefore,payableBefore,shadowBefore,billingBefore,arShadowBefore,cashBefore,cashShadowBefore,statementBefore};
    },true);
    if(exists)await admin.query('DROP SCHEMA roof_ops CASCADE');
    execFileSync(resolve(bin,'pg_restore'+exe),[...common,'-d',restoreName,'--no-owner','--role=roof_ops_owner','--exit-on-error',archive],{env,stdio:'pipe',timeout:60000});
    // A restored backup must never resurrect previously logged-out bearer sessions.
    // Only the isolated, marker-verified restore target is changed here.
    await admin.query('BEGIN');
    try{await admin.query('DELETE FROM roof_ops.identity_session');await admin.query('DELETE FROM roof_ops.identity_login');await admin.query('DELETE FROM roof_ops.delivery_link');await admin.query("UPDATE roof_ops.delivery_outbox SET state='pending',lease_id=NULL,lease_until=NULL WHERE state='leased'");await admin.query('COMMIT');}
    catch(e){await admin.query('ROLLBACK');throw e;}
    const remaining=(await admin.query('SELECT (SELECT count(*) FROM roof_ops.identity_session)+(SELECT count(*) FROM roof_ops.identity_login) AS n')).rows[0];
    if(Number(remaining.n)!==0)throw Error('Restored authentication credentials remain active');
    const restored=await exportDevelopment(restoredPool,context);
    if(before.sha256!==restored.sha256)throw Error('Restored manifest does not match source');
    const documentsAfter=await documentManifest(restoredPool,context);
    if(documentsBefore.sha256!==documentsAfter.sha256)throw Error('Restored document manifest does not match source');
    const crmAfter=await crmManifest(restoredPool,context);
    if(JSON.stringify(crmBefore)!==JSON.stringify(crmAfter))throw Error('Restored CRM manifest does not match source');
    const inspectionsAfter=await inspectionManifest(restoredPool,context);
    if(JSON.stringify(inspectionsBefore)!==JSON.stringify(inspectionsAfter))throw Error('Restored inspection manifest does not match source');
    const estimatesAfter=await estimateManifest(restoredPool,context);
    if(JSON.stringify(estimatesBefore)!==JSON.stringify(estimatesAfter))throw Error('Restored estimate manifest does not match source');
    const proposalsAfter=await proposalManifest(restoredPool,context);
    if(JSON.stringify(proposalsBefore)!==JSON.stringify(proposalsAfter))throw Error('Restored proposal manifest does not match source');
    const deliveriesAfter=await deliveryManifest(restoredPool,context);
    if(JSON.stringify(deliveriesBefore)!==JSON.stringify(deliveriesAfter))throw Error('Restored delivery manifest does not match source');
    const contractsAfter=await contractManifest(restoredPool,context);
    if(JSON.stringify(contractsBefore)!==JSON.stringify(contractsAfter))throw Error('Restored contract/conversion manifest does not match source');
    const takeoffsAfter=await takeoffManifest(restoredPool,context);
    if(JSON.stringify(takeoffsBefore)!==JSON.stringify(takeoffsAfter))throw Error('Restored takeoff manifest does not match source');
    const processingAfter=await processingManifest(restoredPool,context);
    if(JSON.stringify(processingBefore)!==JSON.stringify(processingAfter))throw Error('Restored processing manifest does not match source');
    const cashShadowAfter=await cashShadowManifest(restoredPool,context);
    if(JSON.stringify(cashShadowBefore)!==JSON.stringify(cashShadowAfter))throw Error("Restored cash shadow manifest differs");
    const collectionsAfter=collectionContext?await collectionObservationsManifest(restoredPool,collectionContext):null;
    if(collectionsBefore&&collectionsAfter&&collectionsBefore.sha256!==collectionsAfter.sha256)throw Error('Restored collection observation manifest does not match source');
    const evidenceAfter=await supplementEvidenceManifest(restoredPool,context);
    if(evidenceBefore.sha256!==evidenceAfter.sha256)throw Error('Restored evidence manifest does not match source');
    const supplementsAfter=await supplementsManifest(restoredPool,context);
    if(supplementsBefore.sha256!==supplementsAfter.sha256)throw Error('Restored supplement manifest does not match source');
    const claimsAfter=await claimsManifest(restoredPool,context);
    if(claimsBefore.sha256!==claimsAfter.sha256)throw Error('Restored claim manifest does not match source');
    const jobIdentityAfter=await jobIdentityManifest(restoredPool,context);
    if(JSON.stringify(jobIdentityBefore)!==JSON.stringify(jobIdentityAfter))throw Error('Restored job identity request manifest differs');
    const bankAdjustmentShadowAfter=await bankAdjustmentShadowManifest(restoredPool,context);
    if(JSON.stringify(bankAdjustmentShadowBefore)!==JSON.stringify(bankAdjustmentShadowAfter))throw Error("Restored bank adjustment shadow manifest differs");
    const bankAdjustmentAfter=await bankAdjustmentManifest(restoredPool,context);
    if(JSON.stringify(bankAdjustmentBefore)!==JSON.stringify(bankAdjustmentAfter))throw Error("Restored bank adjustment manifest differs");
    const bankReviewAfter=await bankReviewManifest(restoredPool,context);
    if(JSON.stringify(bankReviewBefore)!==JSON.stringify(bankReviewAfter))throw Error("Restored bank review manifest differs");
    const bankPreparationAfter=await bankPreparationManifest(restoredPool,context);
    if(JSON.stringify(bankPreparationBefore)!==JSON.stringify(bankPreparationAfter))throw Error("Restored bank preparation manifest differs");
    const vendorStatementAfter=await vendorStatementManifest(restoredPool,context);
    if(JSON.stringify(vendorStatementBefore)!==JSON.stringify(vendorStatementAfter))throw Error("Restored supplier statement manifest differs");
    const statementAfter=await statementManifest(restoredPool,context);
    if(JSON.stringify(statementBefore)!==JSON.stringify(statementAfter))throw Error("Restored statement manifest differs");
    const disbursementShadowAfter=await disbursementShadowManifest(restoredPool,context);
    if(JSON.stringify(disbursementShadowBefore)!==JSON.stringify(disbursementShadowAfter))throw Error("Restored supplier payment shadow manifest differs");
    const disbursementAfter=await disbursementManifest(restoredPool,context);
    if(JSON.stringify(disbursementBefore)!==JSON.stringify(disbursementAfter))throw Error("Restored supplier payment manifest differs");
    const openingAfter=await openingManifest(restoredPool,context);
    if(JSON.stringify(openingBefore)!==JSON.stringify(openingAfter))throw Error("Restored opening manifest differs");
    const cashAfter=await cashManifest(restoredPool,context);
    if(JSON.stringify(cashBefore)!==JSON.stringify(cashAfter))throw Error("Restored cash preparation manifest differs");
    const arShadowAfter=await arShadowManifest(restoredPool,context);
    if(JSON.stringify(arShadowBefore)!==JSON.stringify(arShadowAfter))throw Error("Restored customer AR shadow manifest differs");
    const billingAfter=await billingManifest(restoredPool,context);
    if(JSON.stringify(billingBefore)!==JSON.stringify(billingAfter))throw Error("Restored billing manifest differs");
    const shadowAfter=await shadowManifest(restoredPool,context);
    if(JSON.stringify(shadowBefore)!==JSON.stringify(shadowAfter))throw Error("Restored shadow manifest differs");
    const payableAfter=await payableManifest(restoredPool,context);
    if(JSON.stringify(payableBefore)!==JSON.stringify(payableAfter))throw Error("Restored payable manifest differs");
    const financeAfter=await financeManifest(restoredPool,context);
    if(JSON.stringify(financeBefore)!==JSON.stringify(financeAfter))throw Error("Restored financial manifest differs");
    const handoffAfter=await handoffManifest(restoredPool,context);
    if(JSON.stringify(handoffBefore)!==JSON.stringify(handoffAfter))throw Error('Restored handoff manifest differs');
    const costAfter=await costManifest(restoredPool,context);
    if(JSON.stringify(costBefore)!==JSON.stringify(costAfter))throw Error('Restored job-cost manifest differs');
    const completionAfter=await completionManifest(restoredPool,context);
    if(JSON.stringify(completionBefore)!==JSON.stringify(completionAfter))throw Error('Restored completion manifest differs');
    const fieldAfter=await fieldManifest(restoredPool,context);
    if(JSON.stringify(fieldBefore)!==JSON.stringify(fieldAfter))throw Error('Restored daily field manifest differs');
    const productionAfter=await productionManifest(restoredPool,context);
    if(JSON.stringify(productionBefore)!==JSON.stringify(productionAfter))throw Error('Restored production manifest differs');
    const casesAfter=await caseManifest(restoredPool,context);
    if(JSON.stringify(casesBefore)!==JSON.stringify(casesAfter))throw Error('Restored case manifest differs');
    const materialReceiptsAfter=await materialReceiptManifest(restoredPool,context);
    if(JSON.stringify(materialReceiptsBefore)!==JSON.stringify(materialReceiptsAfter))throw Error('Restored material receipt manifest does not match source');
    const issuanceAfter=await issuanceManifest(restoredPool,context);
    if(JSON.stringify(issuanceBefore)!==JSON.stringify(issuanceAfter))throw Error('Restored supplier issuance manifest does not match source');
    const purchasingAfter=await purchasingManifest(restoredPool,context);
    if(JSON.stringify(purchasingBefore)!==JSON.stringify(purchasingAfter))throw Error('Restored purchasing manifest does not match source');
    const extractionAfter=await extractionManifest(restoredPool,context);
    if(JSON.stringify(extractionBefore)!==JSON.stringify(extractionAfter))throw Error('Restored extraction manifest does not match source');
    // Fence every restored lease, including branches outside the exporting operator's scope.
    // Admin is used only to enumerate the already marker-verified isolated restore target.
    const restoredScopes=(await admin.query("SELECT tenant_id,entity_id,array_agg(DISTINCT branch_id) AS branches FROM roof_ops.takeoff_task WHERE state='processing' GROUP BY tenant_id,entity_id")).rows;
    let processingLeasesFenced=0;
    for(const s of restoredScopes)processingLeasesFenced+=await recoverProcessingLeases(restoredPool,{...context,tenantId:s.tenant_id,entityId:s.entity_id,branchIds:s.branches});
    const extractionScopes=(await admin.query('SELECT tenant_id,entity_id,array_agg(DISTINCT branch_id) AS branches FROM roof_ops.extraction_task WHERE lease_id IS NOT NULL GROUP BY tenant_id,entity_id')).rows;
    let extractionLeasesFenced=0;
    for(const s of extractionScopes)extractionLeasesFenced+=await recoverExtractionLeases(restoredPool,{...context,tenantId:s.tenant_id,entityId:s.entity_id,branchIds:s.branches});
    const issueScopes=(await admin.query("SELECT tenant_id,entity_id,array_agg(DISTINCT branch_id) AS branches FROM roof_ops.purchase_issue WHERE state IN('authorized','queued','processing','uncertain','blocked') GROUP BY tenant_id,entity_id")).rows;
    let issuanceLeasesFenced=0;for(const s of issueScopes)issuanceLeasesFenced+=await recoverIssueLeases(restoredPool,{...context,tenantId:s.tenant_id,entityId:s.entity_id,branchIds:s.branches});
    const retried=await createRecord(restoredPool,replayContext,request);
    if(!retried.replayed)throw Error('Restored command receipt was not replayed');
    const after=await exportDevelopment(restoredPool,context);
    if(after.sha256!==restored.sha256)throw Error('Replay modified restored records or audit');
    const role=(await restoredPool.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
    let auditDenied=false;
    try{await withScope(restoredPool,context,c=>c.query('DELETE FROM roof_ops.audit_event'));}catch(e){auditDenied=(e as {code?:string}).code==='42501';}
    if(role.rolsuper||role.rolbypassrls||!auditDenied)throw Error('Restored runtime permissions are not restricted');
    const boundEstimateLines=estimatesBefore.estimates.reduce((n,e)=>n+e.commercial.assemblies.reduce((sum:number,a:any)=>sum+a.lines.filter((l:any)=>l.takeoffBinding).length,0),0);
    const geometryPackages=takeoffsBefore.takeoffs.filter(t=>t.input.geometry).length;
    const report={recoveryCoverage:collectionsBefore?'complete_for_requested_scope':'partial_collection_not_checked',legacyManifestsMatch:true,collectionObservationsVerified:!!collectionsBefore,collectionObservationsMatch:collectionsBefore?true:null,collectionObservationRecords:collectionsBefore?.records.length??null,collectionObservationVersions:collectionsBefore?.versions.length??null,collectionObservationCommands:collectionsBefore?.commands.length??null,evidenceMatch:true,evidenceRecords:evidenceBefore.records.length,evidenceVersions:evidenceBefore.versions.length,supplementsMatch:true,supplementRecords:supplementsBefore.records.length,supplementVersions:supplementsBefore.versions.length,claimsMatch:true,claimRecords:claimsBefore.records.length,claimVersions:claimsBefore.versions.length,jobIdentityMatch:true,jobIdentityRequests:jobIdentityBefore.records.length,jobIdentityVersions:jobIdentityBefore.versions.length,bankAdjustmentShadowMatch:true,bankAdjustmentShadowRecords:bankAdjustmentShadowBefore.records.length,bankAdjustmentShadowVersions:bankAdjustmentShadowBefore.versions.length,bankAdjustmentShadowJournals:bankAdjustmentShadowBefore.journals.length,bankAdjustmentMatch:true,bankAdjustmentRecords:bankAdjustmentBefore.records.length,bankAdjustmentVersions:bankAdjustmentBefore.versions.length,bankReviewMatch:true,bankReviewRecords:bankReviewBefore.records.length,bankReviewVersions:bankReviewBefore.versions.length,bankPreparationMatch:true,bankPreparationRecords:bankPreparationBefore.records.length,bankPreparationVersions:bankPreparationBefore.versions.length,vendorStatementMatch:true,vendorStatementRecords:vendorStatementBefore.records.length,vendorStatementVersions:vendorStatementBefore.versions.length,disbursementShadowMatch:true,disbursementShadowRecords:disbursementShadowBefore.records.length,disbursementShadowJournals:disbursementShadowBefore.journals.length,disbursementMatch:true,disbursementRecords:disbursementBefore.records.length,disbursementVersions:disbursementBefore.versions.length,openingMatch:true,openingRecords:openingBefore.records.length,openingVersions:openingBefore.versions.length,statementMatch:true,statementRecords:statementBefore.records.length,statementVersions:statementBefore.versions.length,cashShadowMatch:true,cashShadowRecords:cashShadowBefore.records.length,cashShadowVersions:cashShadowBefore.versions.length,cashShadowJournals:cashShadowBefore.journals.length,cashMatch:true,cashRecords:cashBefore.records.length,cashVersions:cashBefore.versions.length,arShadowMatch:true,arShadowRecords:arShadowBefore.records.length,arShadowVersions:arShadowBefore.versions.length,arShadowJournals:arShadowBefore.journals.length,billingMatch:true,billingRecords:billingBefore.records.length,billingVersions:billingBefore.versions.length,shadowMatch:true,shadowRecords:shadowBefore.records.length,shadowVersions:shadowBefore.versions.length,shadowJournals:shadowBefore.journals.length,payableMatch:true,payableRecords:payableBefore.records.length,payableVersions:payableBefore.versions.length,financeMatch:true,financeRecords:financeBefore.records.length,financeVersions:financeBefore.versions.length,handoffMatch:true,handoffRecords:handoffBefore.records.length,handoffVersions:handoffBefore.versions.length,costMatch:true,costRecords:costBefore.records.length,costVersions:costBefore.versions.length,completionMatch:true,completionRecords:completionBefore.records.length,completionVersions:completionBefore.versions.length,fieldMatch:true,fieldRecords:fieldBefore.records.length,fieldVersions:fieldBefore.versions.length,productionMatch:true,productionRecords:productionBefore.records.length,productionVersions:productionBefore.versions.length,deliveryCasesMatch:true,deliveryCases:casesBefore.records.length,deliveryCaseVersions:casesBefore.versions.length,materialReceiptsMatch:true,materialReceipts:materialReceiptsBefore.records.length,materialReceiptVersions:materialReceiptsBefore.versions.length,issuanceMatch:true,issuances:issuanceBefore.issues.length,issuanceEvents:issuanceBefore.events.length,issuanceEffects:issuanceBefore.effects.length,issuanceLeasesFenced,purchasingMatch:true,purchasingRecords:purchasingBefore.records.length,purchasingVersions:purchasingBefore.versions.length,extractionMatch:true,extractionTasks:extractionBefore.tasks.length,extractionEvents:extractionBefore.events.length,extractionEffects:extractionBefore.effects.length,extractionLeasesFenced,processingMatch:true,processingTasks:processingBefore.tasks.length,processingEvents:processingBefore.events.length,processingLeasesFenced,geometryCalculationsReproduced:true,geometryPackages,estimateBindingsReproduced:true,boundEstimateLines,takeoffsMatch:true,takeoffs:takeoffsBefore.takeoffs.length,takeoffVersions:takeoffsBefore.versions.length,takeoffCalculationsReproduced:true,contractsMatch:true,contracts:contractsBefore.contracts.length,contractVersions:contractsBefore.versions.length,jobConversions:contractsBefore.conversions.length,contractHandoffsReproduced:true,deliveriesMatch:true,deliveries:deliveriesBefore.deliveries.length,deliveryVersions:deliveriesBefore.versions.length,deliveryArtifactsReproduced:true,recipientLinksInvalidated:true,proposalsMatch:true,proposals:proposalsBefore.proposals.length,proposalVersions:proposalsBefore.versions.length,proposalPresentationsReproduced:true,estimatesMatch:true,estimates:estimatesBefore.estimates.length,estimateVersions:estimatesBefore.versions.length,estimateCalculationsReproduced:true,inspectionsMatch:true,inspections:inspectionsBefore.inspections.length,inspectionHistory:inspectionsBefore.history.length,crmMatch:true,crmLeads:crmBefore.leads.length,crmActivities:crmBefore.activities.length,source:cfg.testName,target:restoreName,restoredSessionsInvalidated:true,documentsMatch:true,documentManifestSha256:documentsBefore.sha256,documentVersions:documentsBefore.versions,documentBytes:documentsBefore.bytes,coherentSnapshot:true,manifestsMatch:!!collectionsBefore,manifestSha256:before.sha256,counts:before.counts,dumpSha256:createHash('sha256').update(await readFile(archive)).digest('hex'),replayedCommandId:retried.result.commandId,auditCountAfterReplay:after.counts.audit_event,runtimeRoleRestricted:true,elapsedMilliseconds:Math.round(performance.now()-started),tool:execFileSync(resolve(bin,'pg_dump'+exe),['--version'],{encoding:'utf8'}).trim(),externalEffects:0};
    await writeFile(resolve(local,'restore-verification.json'),JSON.stringify(report,null,2)+'\n');
    return report;
  }finally{await sourcePool.end();await restoredPool.end();await admin.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const input=process.argv[2];
  if(!input||input.startsWith('--'))throw Error('Supply a synthetic JSON replay case containing context and an already accepted request');
  const {context,request,collectionCoverage}=JSON.parse(await readFile(resolve(input),'utf8')) as {context:RequestContext;request:CreateRequest;collectionCoverage:CollectionCoverage};
  const report=await verifyRestore({context,request,collectionCoverage,replaceSyntheticSchema:process.argv.includes('--replace-synthetic-schema')});
  console.log(JSON.stringify(report,null,2));
}




