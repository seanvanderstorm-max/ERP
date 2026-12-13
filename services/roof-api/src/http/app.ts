import {activeBuildPhase} from './build-phase.js';
import {registerMonthEndReadiness} from '../commercial/month-end-readiness.js';
import {registerWipExport} from '../wip/export.js';
import {registerContractFacts} from '../wip/contract-facts.js';
import {registerObligations} from '../wip/performance-obligations.js';
import {registerWipPolicies} from '../wip/recognition-policies.js';
import {registerPolicyReviews} from '../wip/policy-reviews.js';
import {registerAssignments} from '../wip/policy-assignments.js';
import {registerSignedChanges} from '../wip/signed-changes.js';
import {registerPriceBridges} from '../wip/price-bridge.js';
import {registerPendingChanges} from '../wip/pending-changes.js';
import {registerPendingPrice} from '../wip/pending-price.js';
import {registerPriceEffectiveDates} from '../wip/price-effective-dates.js';
import {registerObservedCosts} from '../wip/observed-costs.js';
import {registerCostInventories} from '../wip/cost-inventory.js';
import {registerCostClassifications} from '../wip/cost-classification.js';
import {registerMaterialCosts} from '../wip/material-costs.js';
import {registerCutoffExceptions} from '../wip/cutoff-cost-exceptions.js';
import {registerCommitments} from '../wip/observed-commitments.js';
import {registerForecastDetails} from '../wip/forecasts.js';
import {registerForecastComparison} from '../wip/forecast-comparison.js';
import {registerMarginMovement} from '../wip/margin-movement.js';
import {registerWipBillingSources} from '../wip/billing-sources.js';
import {registerCutoffCloses} from '../wip/cutoff-closes.js';
import {registerControllerHandoff} from '../wip/controller-handoff.js';
import {registerStockCounts} from '../stock/counts.js';
import {registerControllerExceptions} from '../wip/controller-exceptions.js';
import {registerRollforwards} from '../wip/period-rollforwards.js';
import {registerReconcilingItems} from '../wip/reconciling-items.js';
import {registerExternalControls} from '../wip/external-controls.js';
import {registerContractPositions} from '../wip/contract-positions.js';
import {registerSubcontractComparison} from '../wip/subcontract-retainage-comparison.js';
import {registerCustomerRetainageTreatment} from '../wip/customer-retainage-treatment.js';
import {registerWipBillings} from '../wip/billing-reconciliation.js';
import {registerCompletionCeilings} from '../wip/completion-ceilings.js';
import {registerReviewedMeasurements} from '../wip/reviewed-measurements.js';
import {registerCustomerAcceptances} from '../wip/customer-acceptances.js';
import {registerLossReviews} from '../wip/loss-reviews.js';
import {registerForecastCostBasis} from '../wip/forecast-cost-basis.js';
import {registerCostAdjustments} from '../wip/cost-adjustments.js';
import {registerWipBilling} from '../wip/billing.js';
import {registerWipMeasurement} from '../wip/measurement.js';
import {registerWipForecast} from '../wip/forecast.js';
import {registerSignedJobBase} from '../wip/signed-job-base.js';
import {registerClaimPriceAuthorities} from '../wip/claim-price-authorities.js';
import {registerPendingClaimSources} from '../wip/claim-pending-price-changes.js';
import {registerNativeWipCosts} from '../wip/native-cost-sources.js';
import {registerNativeWipCommitments} from '../wip/native-commitments.js';
import {registerNativeWipBillingLines} from '../wip/native-billing-lines.js';
import {registerNativeWipSubcontractRetainage} from '../wip/native-subcontract-retainage.js';
import {registerRetainageReconciliation} from '../commercial/retainage-reconciliation.js';
import {registerCustomerRetainageAging} from '../commercial/customer-retainage-aging.js';
import {registerBulkImport} from '../bulk-import/http.js';
import {registerWorkspaceSearch} from '../search/http.js';
import {registerLeadFollowups} from '../lead-followups/http.js';
import {registerWorkspaceCatalog} from '../workspace-catalog/http.js';
import {registerLeadsCatalog} from '../leads-catalog/http.js';
import {registerSupplementEvidence} from '../supplement-evidence/http.js';
import {registerBankAdjustmentShadow} from '../bank-adjustment-shadow/http.js';
import {registerSupplements} from '../supplements/http.js';
import {registerClaims} from '../claims/http.js';
import {registerClaimCollections} from '../claim-collections/http.js';
import {registerBusinessLists} from '../search/personal-lists.js';
import {registerMemberEmailTemplates} from '../email-templates/http.js';
import {registerJobIdentity} from '../job-identity/http.js';
import {registerServiceTickets} from '../service-tickets/http.js';
import {registerServicePosition} from '../service-commercial/position-http.js';
import {registerServiceCommercialQueue} from '../service-commercial/queue.js';
import {registerServiceCommercial} from '../service-commercial/http.js';
import {registerServiceDispatch} from '../service-tickets/dispatch.js';
import {registerSectionTimeline} from '../roof-sections/timeline.js';
import {registerProgramQueue} from '../roof-sections/program-work.js';
import {warrantyWorkKinds,projectWarranty} from '../roof-sections/warranty-work.js';
import {agreementWorkKinds,projectAgreement} from '../roof-sections/agreement-work.js';
import {registerMaintenanceObligations} from '../roof-sections/obligations.js';
import {registerRoofSections} from '../roof-sections/http.js';
import {registerServiceMetrics} from '../service-tickets/metrics.js';
import {registerBankAdjustments} from '../bank-adjustments/http.js';
import {registerBankReviews} from '../bank-reviews/http.js';
import {registerBankPreparation} from '../bank-preparation/http.js';
import {registerVendorStatements} from '../vendor-statements/http.js';
import {registerStatements} from '../statements/http.js';
import {registerOpenings} from '../openings/http.js';
import {registerDisbursements} from '../disbursements/http.js';
import {registerDisbursementShadow} from '../disbursement-shadow/http.js';
import {registerCashShadow} from '../cash-shadow/http.js';
import {registerManagementStatements} from '../management-statements/routes.js';
import {registerComparativeStatements} from '../comparative-statements/routes.js';
import {registerOperatingBudgets} from '../operating-budgets/routes.js';
import {registerGroupReporting} from '../group-reporting/routes.js';
import {registerCashForecasts} from '../cash-forecasts/routes.js';
import {registerCash} from '../cash/http.js';
import {registerArShadow} from '../ar-shadow/http.js';
import {registerBilling} from '../billing/http.js';
import {registerShadow} from '../shadow/http.js';
import {registerPayable} from '../payables/http.js';
import {registerFinance} from '../finance/http.js';
import {registerHandoff} from '../handoff/http.js';
import {registerBaselines} from '../operating-baselines/routes.js';
import {registerCompanyStart} from '../company-start/service.js';
import {registerJobBudgetActuals} from '../job-costs/budget-actuals.js';
import {registerCosts} from '../job-costs/http.js';
import {registerCompletion} from '../completion/http.js';
import {registerField} from '../field/http.js';
import {registerProduction} from '../production/http.js';
import {registerDeliveryResolution} from '../delivery-resolution/http.js';
import {registerMaterialReceipts} from '../material-receipts/http.js';
import type {IssuanceOptions} from '../purchasing/issuance-contract.js';
import {registerPurchasing} from '../purchasing/http.js';
import Fastify,{type FastifyRequest} from 'fastify';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {assertContext,requireGrant,uuidPattern,type RequestContext,type Authenticator} from '../auth/context.js';
import {recordKind,type RecordKind} from '../domain/records.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';
import {tenantIsolationCoverage} from '../db/tenant-isolation-readiness.js';
import {listRecords,getRecord,checkJobIdentity} from '../records/repository.js';
import {createRecord,editRecord} from '../commands/receipt.js';
import {bodySchema,listQuery,idParams} from './schemas.js';
import type {IdentityService} from '../auth/identity.js';
import {registerDocuments} from '../documents/http.js';
import type {DocumentOptions} from '../documents/service.js';
import {registerCrm} from '../crm/http.js';
import {registerInspections} from '../inspections/http.js';
import {registerProposals} from '../proposals/http.js';
import {registerDeliveries} from '../deliveries/http.js';
import type {DeliveryOptions} from '../deliveries/adapter.js';
import {registerExtraction} from '../extraction/http.js';
import type {ExtractionOptions} from '../extraction/contract.js';
import {registerProcessing} from '../takeoffs/processing-http.js';
import {registerTakeoffs} from '../takeoffs/http.js';
import {registerContracts} from '../contracts/http.js';
import type {ContractOptions} from '../contracts/service.js';
import {registerEstimates} from '../estimates/http.js';
import {registerTenantEntitlements} from '../tenant-entitlements/http.js';
import {enforceTenantFeaturesIfConfigured} from '../tenant-entitlements/catalog.js';
import {tenantFeaturesForRoute} from '../tenant-entitlements/route-map.js';
export function createApp({pool,authenticate,identity,documents={},deliveries={},contracts={},extraction={},purchasing={}}:{pool:Pool;authenticate?:Authenticator;identity?:IdentityService;documents?:DocumentOptions;deliveries?:DeliveryOptions;contracts?:ContractOptions;extraction?:ExtractionOptions;purchasing?:IssuanceOptions}){
  if((typeof authenticate!=='function'&&!identity)||(authenticate&&identity))throw Error('Exactly one real authenticator or identity service is required; synthetic adapters are test-only');
  const app=Fastify({logger:false,bodyLimit:256*1024,requestIdHeader:false,genReqId:()=>randomUUID(),ajv:{customOptions:{removeAdditional:false,coerceTypes:false,useDefaults:false}}});
  const contexts=new WeakMap<FastifyRequest,RequestContext>();
  async function guard(request:FastifyRequest){
    const principal=identity?await identity.authenticate(request):await authenticate!(request.headers.authorization);assertContext(principal);
    const context=Object.freeze({...principal,branchIds:Object.freeze([...principal.branchIds]),grants:Object.freeze([...principal.grants]),requestId:request.id});
    const features=tenantFeaturesForRoute(request.routeOptions.url??'');
    if(features.length)await withScope(pool,context,client=>enforceTenantFeaturesIfConfigured(client,context,features));
    contexts.set(request,context);
  }
  app.addHook('onSend',async(_request,reply,payload)=>{
    reply.header('cache-control','no-store');reply.header('x-content-type-options','nosniff');reply.header('referrer-policy','no-referrer');return payload;
  });
  app.setErrorHandler((error,request,reply)=>{
    const fastifyError=error as {validation?:unknown;statusCode?:number};
    const safe=fastifyError.validation?new ApiError('INVALID_REQUEST',400,'Invalid request fields'):
      fastifyError.statusCode===413?new ApiError('PAYLOAD_TOO_LARGE',413,'Request body exceeds the limit'):
      fastifyError.statusCode===415?new ApiError('UNSUPPORTED_MEDIA_TYPE',415,'JSON content type required'):
      fastifyError.statusCode===429?new ApiError('RATE_LIMITED',429,'Too many requests; try again later'):
      fastifyError.statusCode===400?new ApiError('INVALID_REQUEST',400,'Invalid request'):safeDatabaseError(error);
    reply.code(safe.status).send({error:safe.code,message:safe.message,requestId:request.id});
  });
  app.setNotFoundHandler((request,reply)=>reply.code(404).send({error:'NOT_FOUND',message:'Route not found',requestId:request.id}));
  if(identity)identity.register(app);
  else app.get('/auth/login',async()=>{throw new ApiError('IDENTITY_NOT_CONFIGURED',503,'Provider-backed identity is not configured');});
  registerBulkImport(app,pool,guard,request=>contexts.get(request)!);
  registerWorkspaceSearch(app,pool,guard,request=>contexts.get(request)!);
  registerLeadFollowups(app,pool,guard,request=>contexts.get(request)!);
  registerWorkspaceCatalog(app,pool,guard,request=>contexts.get(request)!);
  registerLeadsCatalog(app,pool,guard,request=>contexts.get(request)!);
  registerDocuments(app,pool,guard,request=>contexts.get(request)!,documents);
  registerCrm(app,pool,guard,request=>contexts.get(request)!);
  registerInspections(app,pool,guard,request=>contexts.get(request)!);
  registerEstimates(app,pool,guard,request=>contexts.get(request)!);
  registerProposals(app,pool,guard,request=>contexts.get(request)!);
  registerPurchasing(app,pool,guard,request=>contexts.get(request)!,purchasing);
  registerMaterialReceipts(app,pool,guard,request=>contexts.get(request)!);
  registerDeliveryResolution(app,pool,guard,request=>contexts.get(request)!);
  registerProduction(app,pool,guard,request=>contexts.get(request)!);
  registerField(app,pool,guard,request=>contexts.get(request)!);
  registerStatements(app,pool,guard,request=>contexts.get(request)!);
  registerVendorStatements(app,pool,guard,request=>contexts.get(request)!);
  registerBankPreparation(app,pool,guard,request=>contexts.get(request)!);
  registerBankReviews(app,pool,guard,request=>contexts.get(request)!);
  registerBankAdjustments(app,pool,guard,request=>contexts.get(request)!);
  registerBankAdjustmentShadow(app,pool,guard,request=>contexts.get(request)!);
  registerClaims(app,pool,guard,request=>contexts.get(request)!);
  registerClaimCollections(app,pool,guard,request=>contexts.get(request)!);
  registerMemberEmailTemplates(app,pool,guard,request=>contexts.get(request)!);
  registerBusinessLists(app,pool,guard,request=>contexts.get(request)!);
  registerSupplements(app,pool,guard,request=>contexts.get(request)!);
  registerSupplementEvidence(app,pool,guard,request=>contexts.get(request)!);
  registerJobIdentity(app,pool,guard,request=>contexts.get(request)!);
  registerServiceTickets(app,pool,guard,request=>contexts.get(request)!);
  registerServicePosition(app,pool,guard,request=>contexts.get(request)!);
  registerServiceCommercialQueue(app,pool,guard,request=>contexts.get(request)!);
  registerServiceCommercial(app,pool,guard,request=>contexts.get(request)!);
  registerServiceDispatch(app,pool,guard,request=>contexts.get(request)!);
  registerSectionTimeline(app,pool,guard,request=>contexts.get(request)!);
  registerProgramQueue(app,pool,guard,request=>contexts.get(request)!,{program:'warranty',rootKind:'coverage_record',kinds:warrantyWorkKinds,project:projectWarranty});
  registerProgramQueue(app,pool,guard,request=>contexts.get(request)!,{program:'agreements',rootKind:'agreement_draft',kinds:agreementWorkKinds,project:projectAgreement});
  registerMaintenanceObligations(app,pool,guard,request=>contexts.get(request)!);
  registerRoofSections(app,pool,guard,request=>contexts.get(request)!);
  registerServiceMetrics(app,pool,guard,request=>contexts.get(request)!);
  registerOpenings(app,pool,guard,request=>contexts.get(request)!);
  registerDisbursements(app,pool,guard,request=>contexts.get(request)!);
  registerDisbursementShadow(app,pool,guard,request=>contexts.get(request)!);
  registerCashShadow(app,pool,guard,request=>contexts.get(request)!);
  registerManagementStatements(app,pool,guard,request=>contexts.get(request)!);
  registerComparativeStatements(app,pool,guard,request=>contexts.get(request)!);
  registerOperatingBudgets(app,pool,guard,request=>contexts.get(request)!);
  registerGroupReporting(app,pool,guard,request=>contexts.get(request)!);
  registerCashForecasts(app,pool,guard,request=>contexts.get(request)!);
  registerCash(app,pool,guard,request=>contexts.get(request)!);
  registerArShadow(app,pool,guard,request=>contexts.get(request)!);
  registerBilling(app,pool,guard,request=>contexts.get(request)!);
  registerShadow(app,pool,guard,request=>contexts.get(request)!);
  registerPayable(app,pool,guard,request=>contexts.get(request)!);
  registerFinance(app,pool,guard,request=>contexts.get(request)!);
  registerHandoff(app,pool,guard,request=>contexts.get(request)!);
  registerBaselines(app,pool,guard,request=>contexts.get(request)!);
  registerCompanyStart(app,pool,guard,request=>contexts.get(request)!,documents);
  registerJobBudgetActuals(app,pool,guard,request=>contexts.get(request)!);
  registerCosts(app,pool,guard,request=>contexts.get(request)!);
  registerCompletion(app,pool,guard,request=>contexts.get(request)!);
  registerTenantEntitlements(app,pool,guard,request=>contexts.get(request)!);
  registerDeliveries(app,pool,guard,request=>contexts.get(request)!,deliveries);
  registerCustomerRetainageAging(app,pool,guard,request=>contexts.get(request)!);
  registerRetainageReconciliation(app,pool,guard,request=>contexts.get(request)!);
  registerWipForecast(app,pool,guard,request=>contexts.get(request)!);
  registerSignedJobBase(app,pool,guard,request=>contexts.get(request)!);
  registerClaimPriceAuthorities(app,pool,guard,request=>contexts.get(request)!);
  registerPendingClaimSources(app,pool,guard,request=>contexts.get(request)!);
  registerNativeWipCosts(app,pool,guard,request=>contexts.get(request)!);
  registerNativeWipCommitments(app,pool,guard,request=>contexts.get(request)!);
  registerNativeWipBillingLines(app,pool,guard,request=>contexts.get(request)!);
  registerNativeWipSubcontractRetainage(app,pool,guard,request=>contexts.get(request)!);
  registerWipMeasurement(app,pool,guard,request=>contexts.get(request)!);
  registerWipBilling(app,pool,guard,request=>contexts.get(request)!);
  registerWipExport(app,pool,guard,request=>contexts.get(request)!);
  registerContractFacts(app,pool,guard,request=>contexts.get(request)!);
  registerObligations(app,pool,guard,request=>contexts.get(request)!);
  registerWipPolicies(app,pool,guard,request=>contexts.get(request)!);
  registerPolicyReviews(app,pool,guard,request=>contexts.get(request)!);
  registerAssignments(app,pool,guard,request=>contexts.get(request)!);
  registerSignedChanges(app,pool,guard,request=>contexts.get(request)!);
  registerPriceBridges(app,pool,guard,request=>contexts.get(request)!);
  registerPendingChanges(app,pool,guard,request=>contexts.get(request)!);
  registerPendingPrice(app,pool,guard,request=>contexts.get(request)!);
  registerPriceEffectiveDates(app,pool,guard,request=>contexts.get(request)!);
  registerObservedCosts(app,pool,guard,request=>contexts.get(request)!);
  registerCostInventories(app,pool,guard,request=>contexts.get(request)!);
  registerCostClassifications(app,pool,guard,request=>contexts.get(request)!);
  registerMaterialCosts(app,pool,guard,request=>contexts.get(request)!);
  registerCutoffExceptions(app,pool,guard,request=>contexts.get(request)!);
  registerCostAdjustments(app,pool,guard,request=>contexts.get(request)!);
  registerCommitments(app,pool,guard,request=>contexts.get(request)!);
  registerForecastDetails(app,pool,guard,request=>contexts.get(request)!);
  registerForecastComparison(app,pool,guard,request=>contexts.get(request)!);
  registerMarginMovement(app,pool,guard,request=>contexts.get(request)!);
  registerForecastCostBasis(app,pool,guard,request=>contexts.get(request)!);
  registerLossReviews(app,pool,guard,request=>contexts.get(request)!);
  registerCustomerAcceptances(app,pool,guard,request=>contexts.get(request)!);
  registerReviewedMeasurements(app,pool,guard,request=>contexts.get(request)!);
  registerCompletionCeilings(app,pool,guard,request=>contexts.get(request)!);
  registerWipBillingSources(app,pool,guard,request=>contexts.get(request)!);
  registerCutoffCloses(app,pool,guard,request=>contexts.get(request)!);
  registerControllerHandoff(app,pool,guard,request=>contexts.get(request)!);
  registerStockCounts(app,pool,guard,request=>contexts.get(request)!);
  registerControllerExceptions(app,pool,guard,request=>contexts.get(request)!);
  registerRollforwards(app,pool,guard,request=>contexts.get(request)!);
  registerReconcilingItems(app,pool,guard,request=>contexts.get(request)!);
  registerExternalControls(app,pool,guard,request=>contexts.get(request)!);
  registerContractPositions(app,pool,guard,request=>contexts.get(request)!);
  registerSubcontractComparison(app,pool,guard,request=>contexts.get(request)!);
  registerCustomerRetainageTreatment(app,pool,guard,request=>contexts.get(request)!);
  registerWipBillings(app,pool,guard,request=>contexts.get(request)!);
  registerMonthEndReadiness(app,pool,guard,request=>contexts.get(request)!);
  registerContracts(app,pool,guard,request=>contexts.get(request)!,contracts);
  registerTakeoffs(app,pool,guard,request=>contexts.get(request)!);
  registerExtraction(app,pool,guard,request=>contexts.get(request)!,extraction);
  registerProcessing(app,pool,guard,request=>contexts.get(request)!);
  const phase=activeBuildPhase();
  app.get('/health',async()=>({status:'ok',service:'roof-operational-api',phase,scannerConfigured:!!documents.scanner,realDataReady:false}));
  app.get('/ready',async(_request,reply)=>{
    try{
      if(!(await tenantIsolationCoverage(pool)).ready){reply.code(503);return {status:'not-ready'};}
      const role=(await pool.query("SELECT has_function_privilege(current_user,'roof_ops.lock_billing_branch(uuid)','EXECUTE') AND has_function_privilege(current_user,'roof_ops.lock_processing_member(uuid)','EXECUTE') AND has_function_privilege(current_user,'roof_ops.lock_purchase_authority(uuid,uuid)','EXECUTE') AS can_lock_membership,r.rolsuper,r.rolbypassrls,(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='roof_ops' AND c.relname=ANY($1::text[]) AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>r.oid) AS scoped_tables,has_schema_privilege(current_user,'roof_ops','CREATE') AS can_create,has_table_privilege(current_user,'roof_ops.supplement_evidence_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.supplement_evidence_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.supplement_evidence','DELETE') OR has_table_privilege(current_user,'roof_ops.insurance_supplement_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.insurance_supplement_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.insurance_supplement','DELETE') OR has_table_privilege(current_user,'roof_ops.insurance_claim_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.insurance_claim_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.insurance_claim','DELETE') OR has_table_privilege(current_user,'roof_ops.document_rescan','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.job_identity_request_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.job_identity_request_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.job_identity_request','DELETE') OR has_table_privilege(current_user,'roof_ops.bank_adjustment_shadow_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_adjustment_shadow_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_adjustment_shadow_journal','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_adjustment_shadow_record','DELETE') OR has_table_privilege(current_user,'roof_ops.bank_adjustment_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_adjustment_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_adjustment_record','DELETE') OR has_table_privilege(current_user,'roof_ops.bank_review_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_review_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_review_record','DELETE') OR has_table_privilege(current_user,'roof_ops.bank_preparation_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_preparation_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.bank_preparation_record','DELETE') OR has_table_privilege(current_user,'roof_ops.vendor_statement_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.vendor_statement_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.vendor_statement_record','DELETE') OR has_table_privilege(current_user,'roof_ops.audit_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.document_audit','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.document_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.document_content','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.lead_activity','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.lead_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.inspection_history','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.inspection_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.estimate_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.estimate_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.proposal_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.proposal_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.synthetic_delivery_effect','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.contract_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.contract_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.contract_conversion','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_task_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_task_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.extraction_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.extraction_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.synthetic_extraction_effect','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_issue_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_issue_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.synthetic_purchase_effect','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_authority','INSERT,UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.material_receipt_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.material_receipt_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_case_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_case_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.production_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.production_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.field_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.field_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.completion_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.completion_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cost_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cost_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_shadow_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_shadow_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_shadow_journal','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.ar_shadow_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.ar_shadow_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.ar_shadow_journal','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.billing_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.billing_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.shadow_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.shadow_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.shadow_journal','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.payable_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.payable_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.finance_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.finance_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.handoff_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.handoff_command','UPDATE,DELETE') OR NOT has_table_privilege(current_user,'roof_ops.claim_collection_observation','SELECT') OR NOT has_table_privilege(current_user,'roof_ops.claim_collection_observation','INSERT') OR NOT has_table_privilege(current_user,'roof_ops.claim_collection_observation_version','SELECT') OR NOT has_table_privilege(current_user,'roof_ops.claim_collection_observation_version','INSERT') OR NOT has_table_privilege(current_user,'roof_ops.claim_collection_observation_command','SELECT') OR NOT has_table_privilege(current_user,'roof_ops.claim_collection_observation_command','INSERT') OR has_table_privilege(current_user,'roof_ops.claim_collection_observation','DELETE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','id','UPDATE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','tenant_id','UPDATE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','entity_id','UPDATE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','created_at','UPDATE') OR has_table_privilege(current_user,'roof_ops.claim_collection_observation_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.claim_collection_observation_command','UPDATE,DELETE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','claim_id','UPDATE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','job_id','UPDATE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','branch_id','UPDATE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','source','UPDATE') OR has_column_privilege(current_user,'roof_ops.claim_collection_observation','created_by','UPDATE') OR has_table_privilege(current_user,'roof_ops.tenant_lifecycle_event','UPDATE,DELETE') OR has_column_privilege(current_user,'roof_ops.tenant','lifecycle_state','UPDATE') AS can_mutate_audit FROM pg_roles r WHERE r.rolname=current_user",[['claim_collection_observation','claim_collection_observation_version','claim_collection_observation_command','supplement_evidence','supplement_evidence_version','supplement_evidence_command','insurance_supplement','insurance_supplement_version','insurance_supplement_command','insurance_claim','insurance_claim_version','insurance_claim_command','document_rescan','job_identity_request','job_identity_request_version','job_identity_request_command','bank_adjustment_shadow_record','bank_adjustment_shadow_version','bank_adjustment_shadow_command','bank_adjustment_shadow_journal','bank_adjustment_record','bank_adjustment_version','bank_adjustment_command','bank_review_record','bank_review_version','bank_review_command','bank_preparation_record','bank_preparation_version','bank_preparation_command','tenant_lifecycle_event','tenant','legal_entity','branch','customer','property','job','command_receipt','audit_event','document','document_content','document_version','document_receipt','document_audit','lead_stage','lead','lead_activity','lead_receipt','inspection_checklist','inspection','inspection_history','inspection_receipt','estimate','estimate_version','estimate_receipt','proposal','proposal_version','proposal_receipt','delivery','delivery_version','delivery_receipt','delivery_outbox','delivery_link','synthetic_delivery_effect','contract','contract_version','contract_receipt','contract_conversion','takeoff','takeoff_version','takeoff_receipt','takeoff_task','takeoff_task_event','takeoff_task_receipt','extraction_task','extraction_event','extraction_receipt','synthetic_extraction_effect','purchase_record','purchase_version','purchase_receipt','purchase_authority','purchase_issue','purchase_issue_event','purchase_issue_receipt','synthetic_purchase_effect','material_receipt','material_receipt_version','material_receipt_command','delivery_case','delivery_case_version','delivery_case_command','production_record','production_version','production_command','field_record','field_version','field_command','completion_record','completion_version','completion_command','cost_record','cost_version','cost_command','cash_shadow_record','cash_shadow_version','cash_shadow_command','cash_shadow_journal','cash_record','cash_version','cash_command','ar_shadow_record','ar_shadow_version','ar_shadow_command','ar_shadow_journal','billing_record','billing_version','billing_command','shadow_record','shadow_version','shadow_command','shadow_journal','payable_record','payable_version','payable_command','finance_record','finance_version','finance_command','handoff_record','handoff_version','handoff_command','statement_record','statement_version','statement_command','vendor_statement_record','vendor_statement_version','vendor_statement_command','opening_record','opening_version','opening_command','disbursement_record','disbursement_version','disbursement_command','disbursement_shadow_record','disbursement_shadow_version','disbursement_shadow_command','disbursement_shadow_journal']])).rows[0];
      if(!role||!role.can_lock_membership||role.rolsuper||role.rolbypassrls||role.scoped_tables!==146||role.can_create||role.can_mutate_audit||(identity&&!await identity.ready())){reply.code(503);return {status:'not-ready'};}
      const templates = await pool.query(`SELECT c.relrowsecurity AND c.relforcerowsecurity
        AND has_table_privilege(current_user,c.oid,'SELECT') AND has_table_privilege(current_user,c.oid,'INSERT')
        AND has_table_privilege(current_user,c.oid,'DELETE') AND has_column_privilege(current_user,c.oid,'subject','UPDATE')
        AND has_column_privilege(current_user,c.oid,'body','UPDATE') AND has_column_privilege(current_user,c.oid,'version','UPDATE')
        AND NOT has_column_privilege(current_user,c.oid,'member_id','UPDATE') AS ready
        FROM pg_class c WHERE c.oid=to_regclass('roof_ops.member_email_template')`);
      if(templates.rows[0]?.ready!==true){reply.code(503);return {status:'not-ready'};}
      const exportAudit=await pool.query(`SELECT c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>current_user::regrole
        AND has_table_privilege(current_user,c.oid,'INSERT') AND NOT has_table_privilege(current_user,c.oid,'SELECT,UPDATE,DELETE,TRUNCATE')
        AND NOT has_any_column_privilege(current_user,c.oid,'SELECT,UPDATE') AS ready
        FROM pg_class c WHERE c.oid=to_regclass('roof_ops.claim_collection_export_audit')`);
      if(exportAudit.rows[0]?.ready!==true){reply.code(503);return {status:'not-ready'};}
      const tenantExportAudit=await pool.query(`SELECT c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>current_user::regrole AND has_table_privilege(current_user,c.oid,'SELECT') AND has_table_privilege(current_user,c.oid,'INSERT') AND NOT has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE') AND NOT has_any_column_privilege(current_user,c.oid,'UPDATE') AS ready FROM pg_class c WHERE c.oid=to_regclass('roof_ops.tenant_data_export_audit')`);
      if(tenantExportAudit.rows[0]?.ready!==true){reply.code(503);return {status:'not-ready'};}
      const tenantExportAuditHolds=await pool.query(`SELECT c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>current_user::regrole AND has_table_privilege(current_user,c.oid,'SELECT') AND has_table_privilege(current_user,c.oid,'INSERT') AND NOT has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE') AND NOT has_any_column_privilege(current_user,c.oid,'UPDATE') AS ready FROM pg_class c WHERE c.oid=to_regclass('roof_ops.tenant_data_export_audit_hold_event')`);
      if(tenantExportAuditHolds.rows[0]?.ready!==true){reply.code(503);return {status:'not-ready'};}
      const retentionSchedules=await pool.query(`SELECT c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>current_user::regrole
        AND has_table_privilege(current_user,c.oid,'SELECT') AND has_table_privilege(current_user,c.oid,'INSERT')
        AND NOT has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE') AND NOT has_any_column_privilege(current_user,c.oid,'UPDATE') AS ready
        FROM pg_class c WHERE c.oid=to_regclass('roof_ops.tenant_data_export_retention_event')`);
      if(retentionSchedules.rows[0]?.ready!==true){reply.code(503);return {status:'not-ready'};}
      const reconciliation=await pool.query(`SELECT c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>current_user::regrole
        AND has_table_privilege(current_user,c.oid,'SELECT') AND has_table_privilege(current_user,c.oid,'INSERT')
        AND NOT has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE') AND NOT has_any_column_privilege(current_user,c.oid,'UPDATE') AS ready
        FROM pg_class c WHERE c.oid IN (to_regclass('roof_ops.supplement_contract_reconciliation'),to_regclass('roof_ops.commercial_schedule_event'),to_regclass('roof_ops.commercial_progress_event'),to_regclass('roof_ops.commercial_reconciliation_event'))`);
      if(reconciliation.rowCount!==4||reconciliation.rows.some(r=>r.ready!==true)){reply.code(503);return {status:'not-ready'};}
      return {status:'ready',realDataReady:false};
    }
    catch{reply.code(503);return {status:'not-ready'};}
  });
  app.get('/v1/operating-records/scope',{preHandler:guard},async request=>{
    const ctx=contexts.get(request)!;requireGrant(ctx,'scope:read');
    return withScope(pool,ctx,async c=>({
      tenants:(await c.query('SELECT id,slug FROM roof_ops.tenant')).rows,
      entities:(await c.query('SELECT id,code,name FROM roof_ops.legal_entity')).rows,
      branches:(await c.query('SELECT id,code,name FROM roof_ops.branch WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL ORDER BY id',[ctx.branchIds])).rows,
    }));
  });
  // Advisory only: saving still repeats all identity, scope and concurrency checks.
  app.post('/v1/operating-records/jobs/:id/identity-check',{preHandler:guard,schema:{
    params:idParams,querystring:{type:'object',additionalProperties:false},
    body:{type:'object',additionalProperties:false,required:['branchId','customerId','propertyId'],
      properties:Object.fromEntries(['branchId','customerId','propertyId'].map(k=>[k,{type:'string',pattern:uuidPattern.source}]))}
  }},async request=>{
    const match=request.headers['if-match'],parsed=typeof match==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(match):null;
    if(!parsed)throw new ApiError('INVALID_REQUEST',400,'A positive If-Match revision is required');
    const revision=Number(parsed[1]??parsed[2]);
    if(!Number.isSafeInteger(revision))throw new ApiError('INVALID_REQUEST',400,'Revision is outside supported range');
    const {id}=request.params as {id:string};
    return withScope(pool,contexts.get(request)!,c=>checkJobIdentity(c,contexts.get(request)!,id,revision,request.body as Record<string,unknown>));
  });
  for(const key of ['customers','properties','jobs']){
    const kind:RecordKind=recordKind(key),url=`/v1/operating-records/${kind}`;
    app.get(url,{preHandler:guard,schema:{querystring:listQuery}},async request=>{
      const ctx=contexts.get(request)!,query=request.query as {limit?:string;afterId?:string};
      return withScope(pool,ctx,c=>listRecords(c,ctx,kind,{limit:query.limit===undefined?undefined:Number(query.limit),afterId:query.afterId}));
    });
    app.get(`${url}/:id`,{preHandler:guard,schema:{params:idParams}},async request=>{
      const ctx=contexts.get(request)!,{id}=request.params as {id:string};
      return withScope(pool,ctx,c=>getRecord(c,ctx,kind,id));
    });
    app.post(url,{preHandler:guard,schema:{body:bodySchema(kind)}},async(request,reply)=>{
      const key=request.headers['idempotency-key'];
      if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
      const outcome=await createRecord(pool,contexts.get(request)!,{kind,key,payload:request.body as Record<string,unknown>});
      return reply.code(outcome.replayed?200:201).send(outcome.result);
    });
    app.patch(`${url}/:id`,{preHandler:guard,schema:{params:idParams,body:bodySchema(kind,true)}},async request=>{
      const match=request.headers['if-match'];
      const parsed=typeof match==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(match):null;
      if(!parsed)throw new ApiError('INVALID_REQUEST',400,'A positive If-Match revision is required');
      const expectedRevision=Number(parsed[1]??parsed[2]);
      if(!Number.isSafeInteger(expectedRevision))throw new ApiError('INVALID_REQUEST',400,'Revision is outside supported range');
      const {id}=request.params as {id:string};
      return editRecord(pool,contexts.get(request)!,{kind,id,expectedRevision,payload:request.body as Record<string,unknown>});
    });
  }
  return app;
}









