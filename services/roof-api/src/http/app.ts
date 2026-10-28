import {registerStatements} from '../statements/http.js';
import {registerOpenings} from '../openings/http.js';
import {registerDisbursements} from '../disbursements/http.js';
import {registerDisbursementShadow} from '../disbursement-shadow/http.js';
import {registerCashShadow} from '../cash-shadow/http.js';
import {registerCash} from '../cash/http.js';
import {registerArShadow} from '../ar-shadow/http.js';
import {registerBilling} from '../billing/http.js';
import {registerShadow} from '../shadow/http.js';
import {registerPayable} from '../payables/http.js';
import {registerFinance} from '../finance/http.js';
import {registerHandoff} from '../handoff/http.js';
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
import {assertContext,requireGrant,type RequestContext,type Authenticator} from '../auth/context.js';
import {recordKind,type RecordKind} from '../domain/records.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';
import {listRecords,getRecord} from '../records/repository.js';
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
export function createApp({pool,authenticate,identity,documents={},deliveries={},contracts={},extraction={},purchasing={}}:{pool:Pool;authenticate?:Authenticator;identity?:IdentityService;documents?:DocumentOptions;deliveries?:DeliveryOptions;contracts?:ContractOptions;extraction?:ExtractionOptions;purchasing?:IssuanceOptions}){
  if((typeof authenticate!=='function'&&!identity)||(authenticate&&identity))throw Error('Exactly one real authenticator or identity service is required; synthetic adapters are test-only');
  const app=Fastify({logger:false,bodyLimit:256*1024,requestIdHeader:false,genReqId:()=>randomUUID(),ajv:{customOptions:{removeAdditional:false,coerceTypes:false,useDefaults:false}}});
  const contexts=new WeakMap<FastifyRequest,RequestContext>();
  async function guard(request:FastifyRequest){
    const principal=identity?await identity.authenticate(request):await authenticate!(request.headers.authorization);assertContext(principal);
    contexts.set(request,Object.freeze({...principal,branchIds:Object.freeze([...principal.branchIds]),grants:Object.freeze([...principal.grants]),requestId:request.id}));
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
  registerOpenings(app,pool,guard,request=>contexts.get(request)!);
  registerDisbursements(app,pool,guard,request=>contexts.get(request)!);
  registerDisbursementShadow(app,pool,guard,request=>contexts.get(request)!);
  registerCashShadow(app,pool,guard,request=>contexts.get(request)!);
  registerCash(app,pool,guard,request=>contexts.get(request)!);
  registerArShadow(app,pool,guard,request=>contexts.get(request)!);
  registerBilling(app,pool,guard,request=>contexts.get(request)!);
  registerShadow(app,pool,guard,request=>contexts.get(request)!);
  registerPayable(app,pool,guard,request=>contexts.get(request)!);
  registerFinance(app,pool,guard,request=>contexts.get(request)!);
  registerHandoff(app,pool,guard,request=>contexts.get(request)!);
  registerCosts(app,pool,guard,request=>contexts.get(request)!);
  registerCompletion(app,pool,guard,request=>contexts.get(request)!);
  registerDeliveries(app,pool,guard,request=>contexts.get(request)!,deliveries);
  registerContracts(app,pool,guard,request=>contexts.get(request)!,contracts);
  registerTakeoffs(app,pool,guard,request=>contexts.get(request)!);
  registerExtraction(app,pool,guard,request=>contexts.get(request)!,extraction);
  registerProcessing(app,pool,guard,request=>contexts.get(request)!);
  app.get('/health',async()=>({status:'ok',service:'roof-operational-api',phase:'P6B',scannerConfigured:!!documents.scanner,realDataReady:false}));
  app.get('/ready',async(_request,reply)=>{
    try{
      const role=(await pool.query("SELECT has_function_privilege(current_user,'roof_ops.lock_billing_branch(uuid)','EXECUTE') AND has_function_privilege(current_user,'roof_ops.lock_processing_member(uuid)','EXECUTE') AND has_function_privilege(current_user,'roof_ops.lock_purchase_authority(uuid,uuid)','EXECUTE') AS can_lock_membership,r.rolsuper,r.rolbypassrls,(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='roof_ops' AND c.relname=ANY($1::text[]) AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>r.oid) AS scoped_tables,has_schema_privilege(current_user,'roof_ops','CREATE') AS can_create,has_table_privilege(current_user,'roof_ops.audit_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.document_audit','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.document_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.document_content','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.lead_activity','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.lead_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.inspection_history','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.inspection_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.estimate_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.estimate_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.proposal_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.proposal_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.synthetic_delivery_effect','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.contract_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.contract_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.contract_conversion','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_task_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.takeoff_task_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.extraction_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.extraction_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.synthetic_extraction_effect','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_issue_event','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_issue_receipt','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.synthetic_purchase_effect','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.purchase_authority','INSERT,UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.material_receipt_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.material_receipt_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_case_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.delivery_case_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.production_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.production_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.field_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.field_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.completion_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.completion_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cost_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cost_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_shadow_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_shadow_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_shadow_journal','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.cash_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.ar_shadow_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.ar_shadow_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.ar_shadow_journal','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.billing_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.billing_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.shadow_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.shadow_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.shadow_journal','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.payable_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.payable_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.finance_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.finance_command','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.handoff_version','UPDATE,DELETE') OR has_table_privilege(current_user,'roof_ops.handoff_command','UPDATE,DELETE') AS can_mutate_audit FROM pg_roles r WHERE r.rolname=current_user",[['tenant','legal_entity','branch','customer','property','job','command_receipt','audit_event','document','document_content','document_version','document_receipt','document_audit','lead_stage','lead','lead_activity','lead_receipt','inspection_checklist','inspection','inspection_history','inspection_receipt','estimate','estimate_version','estimate_receipt','proposal','proposal_version','proposal_receipt','delivery','delivery_version','delivery_receipt','delivery_outbox','delivery_link','synthetic_delivery_effect','contract','contract_version','contract_receipt','contract_conversion','takeoff','takeoff_version','takeoff_receipt','takeoff_task','takeoff_task_event','takeoff_task_receipt','extraction_task','extraction_event','extraction_receipt','synthetic_extraction_effect','purchase_record','purchase_version','purchase_receipt','purchase_authority','purchase_issue','purchase_issue_event','purchase_issue_receipt','synthetic_purchase_effect','material_receipt','material_receipt_version','material_receipt_command','delivery_case','delivery_case_version','delivery_case_command','production_record','production_version','production_command','field_record','field_version','field_command','completion_record','completion_version','completion_command','cost_record','cost_version','cost_command','cash_shadow_record','cash_shadow_version','cash_shadow_command','cash_shadow_journal','cash_record','cash_version','cash_command','ar_shadow_record','ar_shadow_version','ar_shadow_command','ar_shadow_journal','billing_record','billing_version','billing_command','shadow_record','shadow_version','shadow_command','shadow_journal','payable_record','payable_version','payable_command','finance_record','finance_version','finance_command','handoff_record','handoff_version','handoff_command','statement_record','statement_version','statement_command','opening_record','opening_version','opening_command','disbursement_record','disbursement_version','disbursement_command','disbursement_shadow_record','disbursement_shadow_version','disbursement_shadow_command','disbursement_shadow_journal']])).rows[0];
      if(!role||!role.can_lock_membership||role.rolsuper||role.rolbypassrls||role.scoped_tables!==113||role.can_create||role.can_mutate_audit||(identity&&!await identity.ready())){reply.code(503);return {status:'not-ready'};}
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




