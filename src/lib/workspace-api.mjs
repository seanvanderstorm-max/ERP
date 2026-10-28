export class WorkspaceError extends Error {
  constructor(status,message,code){super(message);this.status=status;this.code=code;}
}
const kind=value=>{if(!['customers','properties','jobs'].includes(value))throw new WorkspaceError(400,'Invalid record type');return value;};
const id=value=>{if(typeof value!=='string'||!/^[a-f0-9-]{36}$/i.test(value))throw new WorkspaceError(400,'Invalid record identifier');return value;};
const documentPath=(recordId,type)=>{if(!['jobs','inspections'].includes(type))throw new WorkspaceError(400,'Invalid document owner');return `/v1/${type}/${id(recordId)}/documents`;};
export class WorkspaceApi {
  #fetch;#csrf;#authority;#epoch=0;
  constructor(fetcher=globalThis.fetch.bind(globalThis)){this.#fetch=fetcher;}
  clear(){this.#csrf=undefined;this.#authority=undefined;this.#epoch++;}
  async request(path,{method='GET',body,headers={},binary=false}={}){
    const epoch=this.#epoch;let response;
    try{response=await this.#fetch(path,{method,body,headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000)});}
    catch{throw new WorkspaceError(503,'The workspace service is unavailable. Please retry.');}
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(response.status===204)return null;
    if(binary&&response.ok){const blob=await response.blob();if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');return blob;}
    if(!response.headers.get('content-type')?.includes('application/json'))throw new WorkspaceError(503,'The workspace service is unavailable. Please retry.');
    let data;try{data=await response.json();}catch{throw new WorkspaceError(503,'The workspace returned an invalid response. Please retry.');}
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    if(!response.ok){if(response.status===401)this.clear();throw new WorkspaceError(response.status,data.message??'The request could not be completed.',data.error);}
    return data;
  }
  async session(){
    const epoch=this.#epoch,data=await this.request('/auth/session'),ctx=data?.context;
    if(!ctx||typeof ctx.subject!=='string'||typeof ctx.tenantId!=='string'||typeof ctx.entityId!=='string'||!Array.isArray(ctx.grants)||!Array.isArray(ctx.branchIds)||typeof data.csrfToken!=='string')throw new WorkspaceError(503,'The workspace session could not be verified.');
    if(epoch!==this.#epoch)throw new WorkspaceError(401,'Your session changed. Sign in again.');
    const authority=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId]);
    if(this.#authority!==undefined&&this.#authority!==authority){this.clear();throw new WorkspaceError(401,'Your workspace changed. Sign in again.');}
    this.#authority=authority;this.#csrf=data.csrfToken;return ctx;
  }
  async mutate(path,{method='POST',payload,headers={},file}={}){
    await this.session();return this.request(path,{method,headers:{'x-csrf-token':this.#csrf,...(file?{'content-type':'application/octet-stream'}:payload!==undefined?{'content-type':'application/json'}:{}),...headers},body:file??(payload===undefined?undefined:JSON.stringify(payload))});
  }
  scope(){return this.request('/v1/operating-records/scope');}
  fieldRecords(){return this.all('/v1/field');}
  costRecords(){return this.all('/v1/job-costs');}
  costRecord(recordId){return this.request('/v1/job-costs/'+id(recordId));}
  costSources(jobId){return this.request('/v1/job-costs/sources?jobId='+id(jobId));}
  costChecks(recordId){return this.request('/v1/job-costs/'+id(recordId)+'/checks');}
  async costVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/job-costs/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  costCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid cost action');return this.mutate('/v1/job-costs'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  statementRead(suffix=''){return this.request('/v1/statements'+suffix);}
  statementCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid statement action');return this.mutate('/v1/statements'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  openingRead(suffix=''){return this.request('/v1/openings'+suffix);}
  openingCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void'].includes(action))throw new WorkspaceError(400,'Invalid opening action');return this.mutate('/v1/openings'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashShadowRead(suffix=''){return this.request('/v1/cash-shadow'+suffix);}
  supplierPaymentShadowRead(suffix=''){return this.request('/v1/supplier-payment-shadow'+suffix);}
  supplierPaymentShadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid supplier payment posting action');return this.mutate('/v1/supplier-payment-shadow'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashShadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid cash posting action');return this.mutate('/v1/cash-shadow'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  arShadowRead(suffix=''){return this.request('/v1/ar-shadow'+suffix);}
  arShadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid customer AR action');return this.mutate('/v1/ar-shadow'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  shadowRead(suffix=''){return this.request('/v1/shadow-ledger'+suffix);}
  shadowCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','void','post'].includes(action))throw new WorkspaceError(400,'Invalid shadow action');return this.mutate('/v1/shadow-ledger'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashRecords(){return this.all('/v1/cash-preparation');}
  cashRecord(recordId){return this.request('/v1/cash-preparation/'+id(recordId));}
  cashSources(){return this.request('/v1/cash-preparation/sources');}
  cashReport(){return this.request('/v1/cash-preparation/report');}
  cashChecks(recordId){return this.request('/v1/cash-preparation/'+id(recordId)+'/checks');}
  async cashVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/cash-preparation/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Cash history is too large to load.');}
  cashCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid cash action');return this.mutate('/v1/cash-preparation'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  cashPrepared(recordId){return this.request('/v1/cash-preparation/'+id(recordId)+'/prepared');}
  supplierPaymentRecords(){return this.all('/v1/supplier-payments');}
  supplierPaymentRecord(recordId){return this.request('/v1/supplier-payments/'+id(recordId));}
  supplierPaymentSources(){return this.request('/v1/supplier-payments/sources');}
  supplierPaymentReport(){return this.request('/v1/supplier-payments/report');}
  supplierPaymentChecks(recordId){return this.request('/v1/supplier-payments/'+id(recordId)+'/checks');}
  async supplierPaymentVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/supplier-payments/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Cash history is too large to load.');}
  supplierPaymentCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid supplier payment action');return this.mutate('/v1/supplier-payments'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  supplierPaymentPrepared(recordId){return this.request('/v1/supplier-payments/'+id(recordId)+'/prepared');}
  billingRecords(){return this.all('/v1/customer-billing');}
  billingRecord(recordId){return this.request('/v1/customer-billing/'+id(recordId));}
  billingSources(){return this.request('/v1/customer-billing/sources');}
  billingChecks(recordId){return this.request('/v1/customer-billing/'+id(recordId)+'/checks');}
  async billingVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/customer-billing/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  billingCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid billing action');return this.mutate('/v1/customer-billing'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  billingPrepared(recordId){return this.request('/v1/customer-billing/'+id(recordId)+'/prepared');}
  payableRecords(){return this.all('/v1/payables');}
  payableRecord(recordId){return this.request('/v1/payables/'+id(recordId));}
  payableSources(){return this.request('/v1/payables/sources');}
  payableChecks(recordId){return this.request('/v1/payables/'+id(recordId)+'/checks');}
  async payableVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/payables/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  payableCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid payable action');return this.mutate('/v1/payables'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  payablePrepared(recordId){return this.request('/v1/payables/'+id(recordId)+'/prepared');}
  financeRecords(){return this.all('/v1/finance-foundation');}
  financeRecord(recordId){return this.request('/v1/finance-foundation/'+id(recordId));}
  financeSources(){return this.request('/v1/finance-foundation/sources');}
  financeChecks(recordId){return this.request('/v1/finance-foundation/'+id(recordId)+'/checks');}
  async financeVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/finance-foundation/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  financeCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid finance action');return this.mutate('/v1/finance-foundation'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  financePrepared(recordId){return this.request('/v1/finance-foundation/'+id(recordId)+'/prepared');}
  handoffRecords(){return this.all('/v1/accounting-handoff');}
  handoffRecord(recordId){return this.request('/v1/accounting-handoff/'+id(recordId));}
  handoffSources(jobId){return this.request('/v1/accounting-handoff/sources?jobId='+id(jobId));}
  handoffChecks(recordId){return this.request('/v1/accounting-handoff/'+id(recordId)+'/checks');}
  async handoffVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/accounting-handoff/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  handoffCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid handoff action');return this.mutate('/v1/accounting-handoff'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  handoffPrepared(recordId){return this.request('/v1/accounting-handoff/'+id(recordId)+'/prepared');}
  completionRecords(){return this.all('/v1/completion');}
  completionRecord(recordId){return this.request('/v1/completion/'+id(recordId));}
  completionSources(jobId){return this.request('/v1/completion/sources?jobId='+id(jobId));}
  completionChecks(recordId){return this.request('/v1/completion/'+id(recordId)+'/checks');}
  async completionVersions(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request('/v1/completion/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Completion history is too large to load.');}
  completionCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid completion action');return this.mutate('/v1/completion'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  fieldSources(){return this.all('/v1/field/sources');}
  fieldRecord(recordId){return this.request('/v1/field/'+id(recordId));}
  async fieldVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/field/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Daily field history is too large to load.');}
  fieldCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid daily field action');return this.mutate('/v1/field'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  productionRecords(){return this.all('/v1/production');}
  productionRecord(recordId){return this.request('/v1/production/'+id(recordId));}
  productionReadiness(recordId){return this.request('/v1/production/'+id(recordId)+'/readiness');}
  async productionVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/production/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Production history is too large to load.');}
  productionCommand(action,payload,key,record){if(!['create','update','submit','approve','reject','revise','discard'].includes(action))throw new WorkspaceError(400,'Invalid production action');return this.mutate('/v1/production'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  deliveryCases(){return this.all('/v1/delivery-resolution');}
  deliveryCaseSources(){return this.all('/v1/delivery-resolution/sources');}
  deliveryCase(recordId){return this.request('/v1/delivery-resolution/'+id(recordId));}
  async deliveryCaseVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/delivery-resolution/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Delivery case history is too large to load.');}
  deliveryCaseCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','reopen','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid delivery case action');return this.mutate('/v1/delivery-resolution'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':String(record.revision)}:{})}});}
  materialReceipts(){return this.all('/v1/material-receipts');}
  materialReceiptSources(){return this.all('/v1/material-receipts/sources');}
  materialReceipt(recordId){return this.request('/v1/material-receipts/'+id(recordId));}
  async materialReceiptVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/material-receipts/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Material receipt history is too large to load.');}
  materialReceiptCommand(action,payload,key,record){if(!['create','update','submit','accept','reject','revise','discard','void'].includes(action))throw new WorkspaceError(400,'Invalid material receipt action');return this.mutate('/v1/material-receipts'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});}
  purchasingPath(kind){if(!['vendor','order'].includes(kind))throw new WorkspaceError(400,'Invalid purchasing record type');return '/v1/purchasing/'+(kind==='vendor'?'vendors':'orders');}
  purchasingList(kind){return this.all(this.purchasingPath(kind));}
  purchaseIssuanceSettings(){return this.request('/v1/purchasing/issuance-settings');}
  purchaseIssuances(recordId){return this.all('/v1/purchasing/orders/'+id(recordId)+'/issuances');}
  async purchaseIssueEvents(issueId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/purchasing/issuances/'+id(issueId)+'/events?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Issuance history is too large to load.');}
  purchaseIssueCommand(action,payload,key,record){if(!['authorize','enqueue','cancel','reconcile'].includes(action))throw new WorkspaceError(400,'Invalid issuance action');return this.mutate('/v1/purchasing/'+(action==='authorize'?'orders':'issuances')+'/'+id(record.id)+'/'+action,{payload,headers:{'idempotency-key':key,'if-match':`"${record.revision}"`}});}
  purchasingRecord(kind,recordId){return this.request(this.purchasingPath(kind)+'/'+id(recordId));}
  async purchasingVersions(kind,recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request(this.purchasingPath(kind)+'/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Purchasing history is too large to load.');}
  purchasingCommand(kind,action,payload,key,record){if(!(kind==='vendor'?['create','update']:['create','update','submit','prepare','reject','revise']).includes(action))throw new WorkspaceError(400,'Invalid purchasing action');return this.mutate(this.purchasingPath(kind)+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});}
  estimates(){return this.all('/v1/estimates');}
  estimate(recordId){return this.request(`/v1/estimates/${id(recordId)}`);}
  async estimateVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request(`/v1/estimates/${id(recordId)}/versions?limit=100&afterVersion=${after}`);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Estimate history is too large to load. Contact your administrator.');}
  estimateTakeoffSources(recordId){return this.all('/v1/estimates/'+id(recordId)+'/takeoff-sources');}
  estimatePreview(record,commercial){return this.mutate(`/v1/estimates/${id(record.id)}/preview`,{payload:{commercial},headers:{'if-match':`"${record.revision}"`}});}
  estimateCommand(action,payload,key,record){
    if(!['create','update','submit','approve','reject','revise','rebase','alternative','bind_takeoff','unbind_takeoff'].includes(action))throw new WorkspaceError(400,'Invalid estimate action');
    const suffix=action==='alternative'?'alternatives':action.replaceAll('_','-');
    return this.mutate('/v1/estimates'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+suffix)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});
  }
  providerQualification(){return this.request('/v1/extraction/qualification');}
  extractionContract(){return this.request('/v1/extraction/contract');}
  extractions(recordId){return this.all('/v1/takeoffs/'+id(recordId)+'/extractions');}
  async extractionEvents(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/extractions/'+id(recordId)+'/events?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Extraction history is too large to load.');}
  extractionCommand(action,payload,key,record){if(!['enqueue','retry','cancel','adopt'].includes(action))throw new WorkspaceError(400,'Invalid extraction command');const path=action==='enqueue'?'/v1/takeoffs/'+id(record.id)+'/extractions':'/v1/extractions/'+id(record.id)+'/'+action;return this.mutate(path,{payload,headers:{'idempotency-key':key,'if-match':'"'+record.revision+'"'}});}
  processingTasks(recordId){return this.all('/v1/takeoffs/'+id(recordId)+'/processing');}
  processingTask(recordId){return this.request('/v1/takeoff-processing/'+id(recordId));}
  async processingEvents(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/takeoff-processing/'+id(recordId)+'/events?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Processing history is too large to load.');}
  processingCommand(action,payload,key,record){if(!['enqueue','retry','cancel'].includes(action))throw new WorkspaceError(400,'Invalid processing action');const path=action==='enqueue'?'/v1/takeoffs/'+id(record.id)+'/processing':'/v1/takeoff-processing/'+id(record.id)+'/'+action;return this.mutate(path,{payload,headers:{'idempotency-key':key,'if-match':'"'+record.revision+'"'}});}
  takeoffs(){return this.all('/v1/takeoffs');}
  takeoff(recordId){return this.request('/v1/takeoffs/'+id(recordId));}
  takeoffHandoff(recordId){return this.request('/v1/takeoffs/'+id(recordId)+'/handoff');}
  async takeoffVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/takeoffs/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Takeoff history is too large to load.');}
  takeoffCommand(action,payload,key,record){if(!['create','revise','process','review'].includes(action))throw new WorkspaceError(400,'Invalid takeoff action');return this.mutate('/v1/takeoffs'+(action==='create'?'':'/'+id(record.id)+'/'+action),{payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  contracts(){return this.all('/v1/contracts');}
  contractSettings(){return this.request('/v1/contracts?limit=1');}
  contract(recordId){return this.request('/v1/contracts/'+id(recordId));}
  jobContractHandoff(recordId){return this.request('/v1/jobs/'+id(recordId)+'/contract-handoff');}
  async contractVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/contracts/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Contract history is too large to load.');}
  contractCommand(action,payload,key,record){if(!['record','accept','convert','void'].includes(action))throw new WorkspaceError(400,'Invalid contract action');return this.mutate('/v1/contracts'+(action==='record'?'':'/'+id(record.id)+'/'+action),{payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  deliveries(){return this.all('/v1/deliveries');}
  deliverySettings(){return this.request('/v1/deliveries?limit=1');}
  delivery(recordId){return this.request('/v1/deliveries/'+id(recordId));}
  async deliveryVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/deliveries/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Delivery history is too large to load.');}
  deliveryCommand(action,payload,key,record){if(!['create','authorize','dispatch','withdraw','expire','link'].includes(action))throw new WorkspaceError(400,'Invalid delivery action');return this.mutate('/v1/deliveries'+(action==='create'?'':'/'+id(record.id)+'/'+(action==='link'?'links':action)),{payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  proposals(){return this.all('/v1/proposals');}
  proposal(recordId){return this.request('/v1/proposals/'+id(recordId));}
  proposalTemplates(){return this.request('/v1/proposals/templates').then(r=>r.records);}
  proposalPreview(recordId){return this.request('/v1/proposals/'+id(recordId)+'/preview');}
  async proposalVersions(recordId){const records=[];let after=0;for(let page=0;page<100;page++){const r=await this.request('/v1/proposals/'+id(recordId)+'/versions?limit=100&afterVersion='+after);records.push(...r.records);if(!r.nextVersion)return records;after=r.nextVersion;}throw new WorkspaceError(503,'Proposal history is too large to load.');}
  proposalCommand(action,payload,key,record){if(!['create','update','submit','prepare','reject','revise','rebase'].includes(action))throw new WorkspaceError(400,'Invalid proposal action');return this.mutate('/v1/proposals'+(action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action)),{method:action==='update'?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':'"'+record.revision+'"'}:{})}});}
  inspections(){return this.all('/v1/inspections');}
  inspection(recordId){return this.request(`/v1/inspections/${id(recordId)}`);}
  inspectionChecklist(){return this.request('/v1/inspections/checklist');}
  inspectionInspectors(){return this.request('/v1/inspections/inspectors').then(r=>r.records);}
  async inspectionHistory(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request(`/v1/inspections/${id(recordId)}/history?limit=100&afterRevision=${after}`);records.push(...r.records);if(!r.nextRevision)return records;after=r.nextRevision;}throw new WorkspaceError(503,'Inspection history is too large to load. Contact your administrator.');}
  inspectionCommand(action,payload,key,record){
    if(!['create','update','complete','reopen','cancel','checklist.configure'].includes(action))throw new WorkspaceError(400,'Invalid inspection action');
    const path=action==='checklist.configure'?'/checklist':action==='create'?'':'/'+id(record.id)+(action==='update'?'':'/'+action);
    return this.mutate('/v1/inspections'+path,{method:['update','checklist.configure'].includes(action)?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});
  }
  leads(){return this.all('/v1/crm/leads');}
  lead(recordId){return this.request(`/v1/crm/leads/${id(recordId)}`);}
  leadStages(){return this.request('/v1/crm/stages').then(r=>r.records);}
  leadOwners(){return this.request('/v1/crm/owners').then(r=>r.records);}
  leadDuplicates(payload){return this.request('/v1/crm/leads/duplicates?'+new URLSearchParams({customerId:payload.customerId,propertyId:payload.propertyId,branchId:payload.branchId})).then(r=>r.records);}
  async leadActivities(recordId){const records=[];let after=0;for(let i=0;i<100;i++){const r=await this.request(`/v1/crm/leads/${id(recordId)}/activities?limit=100&afterRevision=${after}`);records.push(...r.records);if(!r.nextRevision)return records;after=r.nextRevision;}throw new WorkspaceError(503,'History is too large to load. Contact your administrator.');}
  saveLead(payload,key,record){return this.mutate('/v1/crm/leads'+(record?'/'+id(record.id):''),{method:record?'PATCH':'POST',payload,headers:{'idempotency-key':key,...(record?{'if-match':`"${record.revision}"`}:{})}});}
  leadNote(record,note,key){return this.mutate(`/v1/crm/leads/${id(record.id)}/activities`,{payload:{note},headers:{'idempotency-key':key,'if-match':`"${record.revision}"`}});}
  saveLeadStage(stage,payload,key){return this.mutate('/v1/crm/stages/'+encodeURIComponent(stage.code),{method:'PATCH',payload,headers:{'idempotency-key':key,'if-match':`"${stage.revision}"`}});}
  list(type){return this.all(`/v1/operating-records/${kind(type)}`);}
  async all(path){const records=[];let afterId;for(let page=0;page<20;page++){
    const data=await this.request(path+'?limit=100'+(afterId?'&afterId='+encodeURIComponent(afterId):''));
    if(!Array.isArray(data.records))throw new WorkspaceError(503,'The workspace returned an invalid record list.');
    records.push(...data.records);if(!data.nextCursor)return records;if(data.nextCursor===afterId)break;afterId=data.nextCursor;
  }throw new WorkspaceError(503,'This list is too large to load. Contact your administrator.');}
  get(type,recordId){return this.request(`/v1/operating-records/${kind(type)}/${id(recordId)}`);}
  create(type,payload,key){return this.mutate(`/v1/operating-records/${kind(type)}`,{payload,headers:{'idempotency-key':key}});}
  edit(type,recordId,payload,revision){return this.mutate(`/v1/operating-records/${kind(type)}/${id(recordId)}`,{method:'PATCH',payload,headers:{'if-match':`"${revision}"`}});}
  documents(jobId,type='jobs'){return this.all(documentPath(jobId,type));}
  versions(jobId,documentId,type='jobs'){return this.all(`${documentPath(jobId,type)}/${id(documentId)}/versions`);}
  upload(jobId,file,key,document,type='jobs'){
    if(!file||typeof file.name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,159}$/.test(file.name)||file.name.includes('..')||file.name.trim()!==file.name)throw new WorkspaceError(400,'Rename the file using English letters, numbers, spaces, dots, hyphens or underscores (up to 160 characters).');
    if(!['application/pdf','image/png','image/jpeg'].includes(file.type)||file.size<1||file.size>5*1024*1024)throw new WorkspaceError(400,'Choose a PDF, PNG or JPEG containing 1 byte to 5 MiB.');
    return this.mutate(documentPath(jobId,type)+(document?`/${id(document.id)}/versions`:''),{file,headers:{'idempotency-key':key,'x-document-name':file.name,'x-document-type':file.type,...(document?{'if-match':`"${document.revision}"`}:{})}});
  }
  download(jobId,documentId,versionId,type='jobs'){return this.request(`${documentPath(jobId,type)}/${id(documentId)}/versions/${id(versionId)}/content`,{binary:true});}
  retire(jobId,document,type='jobs'){return this.mutate(`${documentPath(jobId,type)}/${id(document.id)}`,{method:'DELETE',headers:{'if-match':`"${document.revision}"`}});}
  async logout(){try{await this.mutate('/auth/logout');}finally{this.clear();}}
}
