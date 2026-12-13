import React,{useState,useEffect,useRef,useCallback} from 'react';
const BulkTransferWorkspace=React.lazy(()=>import('./BulkTransferWorkspace.jsx'));
const OperatingBudgetsWorkspace=React.lazy(()=>import('./OperatingBudgetsWorkspace.jsx'));
const ComparativeStatementsWorkspace=React.lazy(()=>import('./ComparativeStatementsWorkspace.jsx'));
const ManagementStatementsWorkspace=React.lazy(()=>import('./ManagementStatementsWorkspace.jsx'));
const GroupReportingWorkspace=React.lazy(()=>import('./GroupReportingWorkspace.jsx'));
import {availableCashSections} from './lib/cash-sections.mjs';
const CashWorkspace=React.lazy(()=>import('./CashWorkspace.jsx'));
const CashShadowWorkspace=React.lazy(()=>import('./CashShadowWorkspace.jsx'));
const JobIdentityRequests=React.lazy(()=>import('./JobIdentityRequests.jsx'));
const ServiceTickets=React.lazy(()=>import('./ServiceTickets.jsx'));
const RoofSections=React.lazy(()=>import('./RoofSections.jsx'));
const RoofProgramWork=React.lazy(()=>import('./RoofProgramWork.jsx'));
const MaintenanceVisits=React.lazy(()=>import('./MaintenanceVisits.jsx'));
const ServiceBillingQueue=React.lazy(()=>import('./ServiceBillingQueue.jsx'));
const ServiceDispatch=React.lazy(()=>import('./ServiceDispatch.jsx'));
const ClaimsWorkspace=React.lazy(()=>import('./ClaimsWorkspace.jsx'));
const CollectionDisputes=React.lazy(()=>import('./CollectionDisputes.jsx'));
const DatedCollectionsHandoff=React.lazy(()=>import('./DatedCollectionsHandoff.jsx'));
const ContractFactsWorkspace=React.lazy(()=>import('./ContractFactsWorkspace.jsx'));
const CollectionApplications=React.lazy(()=>import('./CollectionApplications.jsx'));
const WipPolicyLibrary=React.lazy(()=>import('./WipPolicyLibrary.jsx'));
const WipLossQueue=React.lazy(()=>import('./WipLossQueue.jsx'));
const WipControllerExceptions=React.lazy(()=>import('./WipControllerExceptions.jsx'));
const PhysicalStockCounts=React.lazy(()=>import('./PhysicalStockCounts.jsx'));
const MyRecounts=React.lazy(()=>import('./MyRecounts.jsx'));
const WipControllerHandoff=React.lazy(()=>import('./WipControllerHandoff.jsx'));
import {canReadPolicies} from './lib/wip-policy.mjs';
const CollectionControllerExceptions=React.lazy(()=>import('./CollectionControllerExceptions.jsx'));
import {availableExceptionKinds} from './lib/collection-controller-exceptions.mjs';
const CollectionFollowupQueue=React.lazy(()=>import('./CollectionFollowupQueue.jsx'));
import {allowedQueueKinds} from './lib/collection-followup-queue.mjs';
const CustomerStatementsWorkspace=React.lazy(()=>import('./CustomerStatementsWorkspace.jsx'));
const SupplierStatementsWorkspace=React.lazy(()=>import('./SupplierStatementsWorkspace.jsx'));
const BankReviewWorkspace=React.lazy(()=>import('./BankReviewWorkspace.jsx'));
const BankAdjustmentsWorkspace=React.lazy(()=>import('./BankAdjustmentsWorkspace.jsx'));
const BankAdjustmentShadowWorkspace=React.lazy(()=>import('./BankAdjustmentShadowWorkspace.jsx'));
const BankPreparationWorkspace=React.lazy(()=>import('./BankPreparationWorkspace.jsx'));
const OpeningBalancesWorkspace=React.lazy(()=>import('./OpeningBalancesWorkspace.jsx'));
const SupplierPaymentsWorkspace=React.lazy(()=>import('./SupplierPaymentsWorkspace.jsx'));
const SupplierPaymentShadowWorkspace=React.lazy(()=>import('./SupplierPaymentShadowWorkspace.jsx'));
const CustomerArWorkspace=React.lazy(()=>import('./CustomerArWorkspace.jsx'));
const CustomerBillingWorkspace=React.lazy(()=>import('./CustomerBillingWorkspace.jsx'));
const ShadowLedgerWorkspace=React.lazy(()=>import('./ShadowLedgerWorkspace.jsx'));
const PayablesWorkspace=React.lazy(()=>import('./PayablesWorkspace.jsx'));
const FinancialFoundationWorkspace=React.lazy(()=>import('./FinancialFoundationWorkspace.jsx'));
const TenantEntitlementsPanel=React.lazy(()=>import('./TenantEntitlementsPanel.jsx'));
import {RoofUsHeader,RoofUsNavigation,workspacePageFromLocation,rememberWorkspacePage,workspacePageVisible} from './RoofUsWorkspace.jsx';
import {WorkspaceApi,WorkspaceError} from './lib/workspace-api.mjs';
import {ShieldCheck,LogOut,RefreshCw,Plus,HardHat,ArrowLeft,LockKeyhole} from 'lucide-react';
import './protected-workspace.css';
import LeadsWorkspace from './LeadsWorkspace.jsx';
import Documents from './PrivateDocuments.jsx';
import InspectionsWorkspace from './InspectionsWorkspace.jsx';
const TakeoffsWorkspace=React.lazy(()=>import('./TakeoffsWorkspace.jsx'));
const PurchasingWorkspace=React.lazy(()=>import('./PurchasingWorkspace.jsx'));
const AccountingHandoffWorkspace=React.lazy(()=>import('./AccountingHandoffWorkspace.jsx'));
const JobCostsWorkspace=React.lazy(()=>import('./JobCostsWorkspace.jsx'));
const CompletionWorkspace=React.lazy(()=>import('./CompletionWorkspace.jsx'));
const FieldWorkspace=React.lazy(()=>import('./FieldWorkspace.jsx'));
const ProductionWorkspace=React.lazy(()=>import('./ProductionWorkspace.jsx'));
const DeliveryResolutionWorkspace=React.lazy(()=>import('./DeliveryResolutionWorkspace.jsx'));
const MaterialReceiptsWorkspace=React.lazy(()=>import('./MaterialReceiptsWorkspace.jsx'));
const ContractSections=React.lazy(()=>import('./ContractSections.jsx'));
const JobContractHandoff=React.lazy(()=>import('./ContractsWorkspace.jsx').then(m=>({default:m.JobContractHandoff})));
const DeliveriesWorkspace=React.lazy(()=>import('./DeliveriesWorkspace.jsx'));
import ProposalsWorkspace from './ProposalsWorkspace.jsx';
import EstimatesWorkspace from './EstimatesWorkspace.jsx';
import OverviewWorkspace from './OverviewWorkspace.jsx';
import IntakeDuplicateReview from './IntakeDuplicateReview.jsx';
import JobSupplierTrace from './JobSupplierTrace.jsx';
import JobOperatingTrace from './JobOperatingTrace.jsx';
import OperatingBaselines from './OperatingBaselines.jsx';
import CompanyStart from './CompanyStart.jsx';
import FreshStartFinance from './FreshStartFinance.jsx';
import FirstJobSetup from './FirstJobSetup.jsx';
import WorkspaceSearch from './WorkspaceSearch.jsx';

const standaloneReports=new Set(['Management statements','Comparative statements','Operating budgets']);
const empty=()=>({customers:[],properties:[],jobs:[]});
const fingerprint=ctx=>JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants]);
const can=(ctx,action)=>!!ctx?.grants.includes(action);
const billingQueueAccess=ctx=>ctx.branchIds.length>0&&['jobs:read','finance:read','finance:entity','cost:read','billing:read'].every(grant=>can(ctx,grant));
const Label=({children})=><span className="protected-label">{children}</span>;
const Notice=({children,error=false})=><div className={`protected-notice ${error?'is-error':''}`} role={error?'alert':'status'}>{children}</div>;
const message=error=>error.status===409?'This record changed. Refresh and review the latest version before trying again.':error.message;

function CreateRecord({type,data,scope,api,onSaved,onCancel,onFailure,setup=null}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(null),[uncertain,setUncertain]=useState(false),[customer,setCustomer]=useState(data.customers[0]?.id??'');
  const pending=useRef(),heading=useRef(),live=useRef(true);
  useEffect(()=>{live.current=true;heading.current?.focus();return()=>{live.current=false;};},[]);
  const singular={customers:'customer',properties:'property',jobs:'job'}[type];
  async function submit(event){event.preventDefault();setError(null);setBusy(true);
    if(!pending.current){const fields=Object.fromEntries(new FormData(event.currentTarget));pending.current={payload:fields,key:crypto.randomUUID()};}
    try{
      const command=pending.current;
      if(setup&&fingerprint(await api.session())!==fingerprint(setup.ctx))throw new WorkspaceError(403,'Your workspace access changed.');
      if(!live.current)return;
      const result=await api.create(type,command.payload,command.key);
      if(!live.current)return;
      const record=result?.record;
      if(!record?.id||!Number.isSafeInteger(record.revision)||record.revision<1||
        (type!=='customers'&&record.customerId!==command.payload.customerId)||
        (type==='jobs'&&(record.propertyId!==command.payload.propertyId||record.branchId!==command.payload.branchId)))throw new WorkspaceError(503,'The saved record could not be verified.');
      if(setup&&fingerprint(await api.session())!==fingerprint(setup.ctx))throw new WorkspaceError(403,'Your workspace access changed.');
      if(!live.current)return;
      pending.current=null;onSaved(type==='jobs'?record.id:undefined,record);
    }catch(e){if(live.current){setError(message(e));setUncertain(!e.status||e.status>=500);if(e.status<500)pending.current=null;onFailure(e);}}
    finally{if(live.current)setBusy(false);}
  }
  const locked=busy||uncertain;
  return <section className="card padded protected-form"><h2 ref={heading} tabIndex={-1}>New {singular}</h2><p>Create a canonical {singular} in this workspace.</p>{scope.branches[0]&&<IntakeDuplicateReview {...{api,onFailure}} branchId={scope.branches[0].id} type={type}/>}
    {error&&<Notice error>{error}{uncertain&&' The request may have completed. Retry the same save to confirm.'}</Notice>}
    <form onSubmit={submit}>
      <fieldset disabled={locked}>
      {type==='customers'?<label><Label>Customer name</Label><input name="displayName" required maxLength={200}/></label>:<>
        <label><Label>Customer</Label><select aria-label="Customer" name="customerId" value={customer} onChange={e=>setCustomer(e.target.value)} required><option value="">Choose a customer</option>{data.customers.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select></label>
        {type==='properties'?<><label><Label>Street address</Label><input name="addressLine1" required maxLength={250}/></label><div className="protected-form-row"><label><Label>City</Label><input name="city" required maxLength={120}/></label><label><Label>State code</Label><input name="stateCode" required maxLength={2} pattern="[A-Z]{2}" defaultValue="TX"/></label><label><Label>ZIP code</Label><input name="postalCode" required maxLength={20} inputMode="text"/></label></div></>:<>
          <label><Label>Property</Label><select aria-label="Property" name="propertyId" key={customer} required defaultValue={setup?.propertyId??''}><option value="">Choose this customer’s property</option>{data.properties.filter(p=>p.customerId===customer).map(p=><option key={p.id} value={p.id}>{p.addressLine1}, {p.city}</option>)}</select></label>
          <label><Label>Branch</Label><select aria-label="Branch" name="branchId" required defaultValue={setup&&scope.branches.length>1?'':undefined}>
            {setup&&scope.branches.length>1&&<option value="">Choose a branch</option>}{scope.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label><Label>Job name</Label><input name="name" required maxLength={200}/></label><label><Label>Job number</Label><input name="number" required maxLength={64}/></label><input type="hidden" name="state" value="draft"/>
        </>}
      </>}
      </fieldset>
      <div className="protected-actions"><button className="button primary" disabled={busy}>{busy?'Saving…':uncertain?'Retry save':`Save ${singular}`}</button><button type="button" className="button secondary" disabled={locked} onClick={onCancel}>Cancel</button></div>
    </form></section>;
}

function JobIdentityReview({job,ctx,scope,data,api,onFailure}){
  const [branchId,setBranchId]=useState(job.branchId),[customerId,setCustomerId]=useState(job.customerId),[propertyId,setPropertyId]=useState(job.propertyId);
  const [busy,setBusy]=useState(false),[result,setResult]=useState(null),[error,setError]=useState('');
  const generation=useRef(0),mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;};},[]);
  const customers=data.customers.filter(c=>!c.disabledAt),branches=scope?.branches??[],properties=data.properties.filter(p=>!p.disabledAt&&p.customerId===customerId);
  const authorized=['jobs:read','jobs:update','customers:read','properties:read'].every(g=>can(ctx,g));
  if(!authorized||!customers.length||!data.properties.length||!branches.length)return null;
  function reset(){generation.current++;setResult(null);setError('');setBusy(false);}
  async function submit(event){
    event.preventDefault();const sequence=++generation.current;setBusy(true);setResult(null);setError('');
    try{const response=await api.jobIdentityCheck(job.id,{branchId,customerId,propertyId},job.revision);if(mounted.current&&sequence===generation.current)setResult(response.status);}
    catch(e){if(mounted.current&&sequence===generation.current){setError(e.status===409?'This job changed. Refresh the workspace before reviewing it again.':e.message);onFailure(e);}}
    finally{if(mounted.current&&sequence===generation.current)setBusy(false);}
  }
  const text={no_change:'The selected details match this job.',allowed_at_check:'No retained dependency was found for the selected details at this check.',retained_dependency:'Retained records require review before these details can change. Contact your administrator.'};
  return <details className="protected-identity-review" onToggle={e=>{if(!e.currentTarget.open)reset();}}>
    <summary>Review job identity</summary>
    <p>Check a proposed branch, customer and property. This check does not change the job, reserve the result or authorize a correction or transfer.</p>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <label><Label>Proposed branch</Label><select aria-label="Proposed branch" value={branchId} onChange={e=>{reset();setBranchId(e.target.value);}} required><option value="">Choose a branch</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label><Label>Proposed customer</Label><select aria-label="Proposed customer" value={customerId} onChange={e=>{reset();setCustomerId(e.target.value);setPropertyId('');}} required><option value="">Choose a customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select></label>
        <label><Label>Proposed property</Label><select aria-label="Proposed property" value={propertyId} onChange={e=>{reset();setPropertyId(e.target.value);}} required><option value="">Choose this customer’s property</option>{properties.map(p=><option key={p.id} value={p.id}>{p.addressLine1}, {p.city}</option>)}</select></label>
      </fieldset>
      {result&&<Notice>{text[result]} Recheck before taking any later action.</Notice>}{error&&<Notice error>{error}</Notice>}
      <button className="button secondary" disabled={busy}>{busy?'Checking…':'Check identity'}</button>
    </form>
  </details>;
}

function JobEditor({job,ctx,scope,data,api,onSaved,onFailure}){
  const [error,setError]=useState(null),[busy,setBusy]=useState(false),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);const pending=useRef();
  async function submit(event){event.preventDefault();setBusy(true);setError(null);
    pending.current??={payload:Object.fromEntries(new FormData(event.currentTarget)),revision:job.revision};
    try{await api.edit('jobs',job.id,pending.current.payload,pending.current.revision);onSaved(job.id);}
    catch(e){setError(message(e));setConflict(e.status===409);setUncertain(e.status>=500);if(e.status<500)pending.current=null;onFailure(e);}
    finally{setBusy(false);}
  }
  return <section className="card padded"><div className="section-head"><h2>Job details</h2><span className="badge">Revision {job.revision}</span></div><p>Number {job.number} · {job.state}</p>
    {can(ctx,'jobs:update')?<form onSubmit={submit}>{error&&<Notice error>{error}</Notice>}<fieldset disabled={busy||conflict||uncertain}><label><Label>Job name</Label><input name="name" required maxLength={200} defaultValue={job.name}/></label><label><Label>Job state</Label><select aria-label="Job state" name="state" defaultValue={job.state}><option value="draft">Draft</option><option value="ready">Ready</option><option value="archived">Archived</option></select></label></fieldset><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry changes':'Save changes'}</button>{conflict&&<button type="button" className="button secondary" onClick={()=>onSaved(job.id)}>Refresh and review</button>}</div></form>:<Notice>This session can view this job. Editing is not permitted.</Notice>}
    <JobSupplierTrace key={job.id} {...{api,onFailure,ctx,job}}/>
    <JobOperatingTrace key={job.id} {...{api,onFailure,ctx,job}}/>
    <JobIdentityReview {...{job,ctx,scope,data,api,onFailure}}/>
    {can(ctx,'jobs:read')&&can(ctx,'properties:read')&&<React.Suspense fallback={<p>Loading roof sections…</p>}><RoofSections key={job.id} {...{job,ctx,api,onFailure}}/></React.Suspense>}
    {can(ctx,'jobs:read')&&<React.Suspense fallback={<p>Loading service tickets…</p>}><ServiceTickets {...{job,ctx,api,onFailure}} onRefreshJob={()=>onSaved(job.id)}/></React.Suspense>}
    {can(ctx,'jobs:read')&&can(ctx,'job-identity:read')&&<React.Suspense fallback={<p>Loading identity requests…</p>}><JobIdentityRequests {...{job,ctx,scope,data,api,onFailure}} onApplied={onSaved}/></React.Suspense>}
  </section>;
}

function Workspace(){
  const api=useRef(new WorkspaceApi()).current;
  const [ctx,setCtx]=useState(null),[scope,setScope]=useState(null),[data,setData]=useState(empty),[status,setStatus]=useState('loading'),[error,setError]=useState(''),[page,setPage]=useState(workspacePageFromLocation),[selected,setSelected]=useState(null),[searchCustomer,setSearchCustomer]=useState(null),[form,setForm]=useState(null),[search,setSearch]=useState(''),[searchRevision,setSearchRevision]=useState(0),[searchOpen,setSearchOpen]=useState(false),[mobile,setMobile]=useState(false),[notice,setNotice]=useState(''),[claimJobId,setClaimJobId]=useState(null);
  const [loadProgress,setLoadProgress]=useState({}),[recordPage,setRecordPage]=useState(0),[leadTarget,setLeadTarget]=useState(null);
  const [firstSelection,setFirstSelection]=useState({});
  const [contractTarget,setContractTarget]=useState(null),[claimReturn,setClaimReturn]=useState(null);
  const [postingSource,setPostingSource]=useState(null);
  const [deliverySource,setDeliverySource]=useState(null);
  const [proposalSource,setProposalSource]=useState(null);
  const [operationSource,setOperationSource]=useState(null),[cashInvoice,setCashInvoice]=useState(null);
  const activePage=useRef(page);
  activePage.current=page;
  const [catalogsReady,setCatalogsReady]=useState(false);
  const needsCatalogs=!standaloneReports.has(page);
  const fieldLeaveGuard=useRef(null);
  const mayLeaveField=()=>fieldLeaveGuard.current?.()??true;
  const generation=useRef(0),searchGeneration=useRef(0),current=useRef(null),heading=useRef(),activeAt=useRef(Date.now()),checking=useRef(false),loadAbort=useRef(null);
  const clearPrivate=useCallback(()=>{loadAbort.current?.abort();loadAbort.current=null;searchGeneration.current++;setData(empty());setCatalogsReady(false);setScope(null);setSelected(null);setSearchCustomer(null);setForm(null);setSearch('');setNotice('');setMobile(false);setSearchOpen(false);setClaimJobId(null);setContractTarget(null);setClaimReturn(null);setOperationSource(null);setCashInvoice(null);setProposalSource(null);setDeliverySource(null);setPostingSource(null);setLeadTarget(null);setLoadProgress({});setRecordPage(0);setFirstSelection({});},[]);
  const fail=useCallback(e=>{
    if(e.status===401){const wasSignedIn=!!current.current;generation.current++;api.clear();current.current=null;setCtx(null);clearPrivate();setError('');setStatus(wasSignedIn?'expired':'signed-out');}
  },[api,clearPrivate]);
  const readCatalogs=useCallback(async(identity,signal,version)=>{
    const fingerprints={};
    const pairs=await Promise.all(['customers','properties','jobs'].map(async type=>{
      if(!can(identity,type+':read'))return [type,[]];
      const records=await api.list(type,{expectedScope:identity,signal,
        onComplete:value=>{fingerprints[type]=value;},
        onProgress:count=>{if(!signal.aborted&&version===generation.current)setLoadProgress(old=>({...old,[type]:count}));}});
      return [type,records];
    }));
    await api.recheckCatalogs({expectedScope:identity,fingerprints,signal});
    return Object.fromEntries(pairs);
  },[api]);
  const load=useCallback(async(keepJobId)=>{
    const version=++generation.current;setStatus('loading');setError('');clearPrivate();
    const controller=new AbortController();loadAbort.current=controller;
    try{
      const identity=await api.session(),organization=await api.scope();
      const defer=!keepJobId&&standaloneReports.has(activePage.current);
      const records=defer?empty():await readCatalogs(identity,controller.signal,version);
      if(defer&&fingerprint(await api.session())!==fingerprint(identity))throw new WorkspaceError(403,'Your workspace access changed.');
      if(version!==generation.current)return;
      current.current=identity;setCtx(identity);setScope(organization);setData(records);setCatalogsReady(!defer);setStatus('ready');
      if(keepJobId)setSelected(records.jobs.find(j=>j.id===keepJobId)??null);
    }catch(e){controller.abort();if(version!==generation.current)return;if(e.status===401)fail(e);else{setError(message(e));setStatus(e.status===403?'forbidden':'error');}}
    finally{if(loadAbort.current===controller)loadAbort.current=null;}
  },[api,clearPrivate,fail,readCatalogs]);
  useEffect(()=>{
    if(status!=='ready'||!ctx||catalogsReady||!needsCatalogs)return;
    const controller=new AbortController(),version=generation.current;
    loadAbort.current=controller;
    const active=()=>version===generation.current&&!controller.signal.aborted;
    readCatalogs(ctx,controller.signal,version).then(records=>{
      if(active()){setData(records);setCatalogsReady(true);}
    }).catch(e=>{
      if(!active())return;
      controller.abort();
      if(e.status===401)fail(e);
      else{clearPrivate();setError(message(e));setStatus(e.status===403?'forbidden':'error');}
    });
    return ()=>{controller.abort();if(loadAbort.current===controller)loadAbort.current=null;};
  },[status,ctx,catalogsReady,needsCatalogs,readCatalogs,fail,clearPrivate]);
  const onFailure=useCallback(e=>{if(e.status===401)fail(e);else if(e.status===403)void load();},[fail,load]);
  useEffect(()=>{void load();return()=>{generation.current++;api.clear();};},[load,api]);
  useEffect(()=>{
    const activity=()=>{activeAt.current=Date.now();};
    const check=async()=>{if(checking.current||!current.current||document.hidden||Date.now()-activeAt.current>60000)return;checking.current=true;
      try{const identity=await api.session();if(current.current&&fingerprint(identity)!==fingerprint(current.current))await load();}catch(e){if(e.status===401)fail(e);else{generation.current++;clearPrivate();setError(message(e));setStatus('error');}}finally{checking.current=false;}};
    const focus=()=>{activity();void check();};const timer=setInterval(check,30000);
    window.addEventListener('focus',focus);window.addEventListener('pointerdown',activity);window.addEventListener('keydown',activity);
    return()=>{clearInterval(timer);window.removeEventListener('focus',focus);window.removeEventListener('pointerdown',activity);window.removeEventListener('keydown',activity);};
  },[api,load,fail,clearPrivate]);
  useEffect(()=>{if(page!=='Search'||selected||searchCustomer)heading.current?.focus();},[page,selected?.id,searchCustomer?.id,form,status]);
  function openPage(target){searchGeneration.current++;setPage(target);setSelected(null);setSearchCustomer(null);setForm(null);setSearch('');setSearchOpen(false);setMobile(false);setNotice('');setClaimJobId(null);setContractTarget(null);setClaimReturn(null);setOperationSource(null);setCashInvoice(null);setProposalSource(null);setDeliverySource(null);setPostingSource(null);setLeadTarget(null);}
  function navigate(target){if(!mayLeaveField())return;rememberWorkspacePage(target);openPage(target);}
  useEffect(()=>{
    const restore=()=>{
      if(!mayLeaveField()){rememberWorkspacePage('Field records');return;}
      openPage(workspacePageFromLocation());
    };
    window.addEventListener('popstate',restore);
    return ()=>window.removeEventListener('popstate',restore);
  },[]);
  useEffect(()=>{
    if(status!=='ready'||!ctx)return;
    const visible=workspacePageVisible(page,{inventory:can(ctx,'material-receipts:read'),
      cash:availableCashSections(ctx.grants).length>0,reporting:can(ctx,'finance:read')&&can(ctx,'finance:entity')},ctx.grants);
    if(!visible){rememberWorkspacePage('Overview',true);openPage('Overview');}
  },[ctx,status,page]);
  function openFollowupLead(id){navigate('Leads');setLeadTarget(id);}
  async function openSearchResult(kind,row,isCurrent){
    const token=searchGeneration.current;setNotice('');
    try{
      const identity=await api.session();if(token!==searchGeneration.current||!isCurrent())return;
      if(fingerprint(identity)!==fingerprint(ctx)||!identity.grants.includes(kind+':read'))throw new WorkspaceError(403,'Your access changed. Refreshing the workspace.');
      const record=await api.workspaceSearchRecord(kind,row.id);if(token!==searchGeneration.current||!isCurrent())return;
      if(!record||record.id!==row.id||!Number.isSafeInteger(record.revision)||record.revision<1||kind==='jobs'&&(!identity.branchIds.some(id=>id.toLowerCase()===String(record.branchId).toLowerCase())||typeof record.name!=='string'||typeof record.number!=='string')||kind==='customers'&&typeof record.displayName!=='string')throw new WorkspaceError(503,'The current record could not be verified. Refresh search and try again.');
      setSearchOpen(false);setMobile(false);if(kind==='jobs'){setSearchCustomer(null);setSelected(record);}else{setSelected(null);setSearchCustomer(record);}
    }catch(e){if(token===searchGeneration.current&&isCurrent()){setNotice(e.message);if(e.status===404||e.status===409){searchGeneration.current++;setSearchRevision(n=>n+1);}onFailure(e);}}
  }
  async function logout(){if(!mayLeaveField())return;try{await api.logout();generation.current++;current.current=null;setCtx(null);clearPrivate();setStatus('signed-out');}catch(e){if(e.status===401)fail(e);else{generation.current++;clearPrivate();setError('Sign-out could not be confirmed. Retry before leaving this device.');setStatus('error');}}}
  function rememberRecord(type,record){setData(old=>({...old,[type]:[...old[type].filter(r=>r.id!==record.id),record]}));}
  const type={Customers:'customers',Properties:'properties',Jobs:'jobs'}[page];
  const rows=type?(data[type]??[]).filter(r=>JSON.stringify(Object.values(r).filter(v=>typeof v==='string')).toLowerCase().includes(search.toLowerCase())):[];
  useEffect(()=>{setRecordPage(0);},[type,search]);
  const pageSize=50,totalPages=Math.max(1,Math.ceil(rows.length/pageSize)),visiblePage=Math.min(recordPage,totalPages-1),visibleRows=rows.slice(visiblePage*pageSize,(visiblePage+1)*pageSize);
  const allowedCreate=type&&can(ctx,type+':create');
  const loadingCatalogs=status==='ready'&&needsCatalogs&&!catalogsReady;
  const ready=!!ctx&&status==='ready'&&!loadingCatalogs;
  const dependencyMissing=type==='properties'?!data.customers.length:type==='jobs'?!data.customers.length||!data.properties.length||!scope?.branches.length:false;
  const singular={customers:'customer',properties:'property',jobs:'job'};
  const label=selected?selected.name:searchCustomer?searchCustomer.displayName:form?`New ${singular[form]}`:page==='Overview'?'Your workspace':page==='Settings'?'Access & session':page==='Physical stock counts'?'Inventory & stock counts':page;
  return <div className="dark-shell protected-shell">
    <a className="protected-skip" href="#workspace-content">Skip to content</a>
    <RoofUsHeader profileName={ctx?'Workspace member':'RoofUs workspace'} profileRole={ctx?'Authenticated session':'Sign in to continue'} avatar="RU" showNotifications={false} search={search} searchDisabled={!ready} onSearch={value=>{if(!mayLeaveField())return;searchGeneration.current++;setSearch(value);setPage('Search');setSelected(null);setSearchCustomer(null);setForm(null);setNotice('');}} searchOpen={searchOpen} onToggleSearch={value=>{setSearchOpen(value);setMobile(false);}} onAccount={()=>navigate('Settings')} onHome={()=>navigate('Overview')} mobileOpen={mobile} onToggleMenu={()=>setMobile(!mobile)}/>
    {ctx&&<RoofUsNavigation protectedMode grants={ctx.grants} showInventory={can(ctx,'material-receipts:read')} showCash={availableCashSections(ctx?.grants??[]).length>0} showCashForecast={can(ctx,'finance:read')&&can(ctx,'finance:entity')} workspaceName={scope?.entities?.[0]?.name??'Your workspace'} page={selected?'Job workspace':['Service dispatch','Maintenance visits','Service billing queue','Warranty work queue','Agreement work queue','Collection follow-up queue','Controller collection exceptions','WIP recognition policies','Forecast loss queue','Controller workpaper exceptions','Controller handoff'].includes(page)?'Jobs':page} navigate={navigate} mobileOpen={mobile} onClose={()=>setMobile(false)} onCompany={()=>navigate('Settings')} onHelp={()=>{setNotice('Records and document access are controlled by your workspace permissions. Contact your administrator for access changes.');setMobile(false);}}/>}
    <main id="workspace-content" className={`protected-main ${ctx?'':'without-navigation'}`} tabIndex={-1}>
      {status==='loading'||loadingCatalogs?<section className="card padded protected-gate"><ShieldCheck/><h1 ref={heading} tabIndex={-1}>{loadingCatalogs?'Loading workspace records…':'Opening your workspace…'}</h1><p>Verifying your session and loading permitted records. Large workspaces can take longer.</p>{Object.keys(loadProgress).length>0&&<p>Loaded so far: {Object.entries(loadProgress).map(([name,count])=>`${name} ${count.toLocaleString()}`).join(' · ')}</p>}<p>Records are a live view and may change while loading.</p></section>:
      ['signed-out','expired'].includes(status)?<section className="card padded protected-gate"><LockKeyhole/><div className="eyebrow">ROOFUS · OPERATIONS</div><h1 ref={heading} tabIndex={-1}>{status==='expired'?'Your session has ended':'One workspace. Every roof.'}</h1><p>{status==='expired'?'Sign in again to continue. Private records have been cleared from this screen.':'Sign in to access your company’s customers, properties, jobs and private documents.'}</p><a className="button primary" href="/auth/login">Sign in to RoofUs</a><a className="protected-demo-link" href="/demo">Explore the separate sample accounting demo</a></section>:
      status==='error'||status==='forbidden'?<section className="card padded protected-gate"><ShieldCheck/><h1 ref={heading} tabIndex={-1}>{status==='forbidden'?'Workspace access is restricted':'Workspace unavailable'}</h1><Notice error>{error}</Notice><div className="protected-actions"><button className="button primary" onClick={()=>load()}>Retry workspace</button>{ctx&&<button className="button secondary" onClick={logout}>Retry sign out</button>}</div><a className="protected-demo-link" href="/demo">Open the separate sample demo</a></section>:
      <><div className="protected-heading"><div><div className="eyebrow">{scope?.entities?.[0]?.name} · OPERATIONS</div><h1 ref={heading} tabIndex={-1}>{label}</h1><p>{selected?`Canonical job · ${selected.number}`:page==='Operating budgets'?'Plan operating costs and compare actual results with the approved budget.':page==='Comparative statements'?'Compare two closed months and reconcile changes in cash and equity.':page==='Management statements'?'Review monthly results by branch, department and cost center.':page==='Group reporting'?'Prepare and review financial statements for the reporting group.':page==='Cash forecast'?'Plan cash, record customer payments and compare job costs with their budgets.':page==='Physical stock counts'?'Manage stock movements, equipment, and physical counts by location.':'Your permitted records, retrieved from the workspace service.'}</p></div><div className="protected-actions"><button className="button secondary" onClick={()=>{if(mayLeaveField())void load(selected?.id);}}><RefreshCw size={15}/>Refresh workspace</button><button className="button secondary" onClick={logout}><LogOut size={15}/>Sign out</button></div></div>
      {notice&&<Notice>{notice}</Notice>}
      {form?<CreateRecord key={form} type={form} data={data} scope={scope} api={api} onSaved={jobId=>{if(jobId)navigate('Jobs');void load(jobId);}} onCancel={()=>setForm(null)} onFailure={onFailure}/>:
      selected?<><button className="text-button" onClick={()=>setSelected(null)}><ArrowLeft size={15}/>{page==='Search'?'Back to search':'Back to jobs'}</button>{['contracts:read','jobs:read','deliveries:read','proposals:read','estimates:read','inspections:read','customers:read','properties:read'].every(g=>can(ctx,g))&&<React.Suspense fallback={<p>Loading contract handoff…</p>}><JobContractHandoff job={selected} {...{api,ctx,onFailure}}/></React.Suspense>}<JobEditor key={selected.id+'-'+selected.revision} job={selected} ctx={ctx} scope={scope} data={data} api={api} onSaved={load} onFailure={onFailure}/><React.Suspense fallback={<p>Loading collection disputes…</p>}><CollectionDisputes job={selected} {...{api,ctx,onFailure}}/><CollectionApplications job={selected} {...{api,ctx,onFailure}}/><ContractFactsWorkspace job={selected} {...{api,ctx,scope,onFailure}}/><DatedCollectionsHandoff job={selected} {...{api,ctx,onFailure}}/></React.Suspense>{can(ctx,'claims:read')&&can(ctx,'jobs:read')&&<section className="card padded"><h2>Insurance claims</h2><p>Review claims and observed insurer status for this job.</p><button className="button secondary" onClick={()=>{navigate('Insurance claims');setClaimJobId(selected.id);}}>Open this job’s claims</button></section>}{can(ctx,'documents:read')?<Documents key={selected.id+'-'+selected.revision} owner={selected} uploadAllowed={selected.state!=="archived"} ctx={ctx} api={api} onFailure={onFailure}/>:<Notice>This session does not permit private document access.</Notice>}</>:
      searchCustomer?<section className="card padded"><button className="text-button" onClick={()=>setSearchCustomer(null)}><ArrowLeft size={15}/>Back to search</button><h2>{searchCustomer.displayName}</h2><p>Customer · revision {searchCustomer.revision}</p></section>:
      page==='Service billing queue'&&billingQueueAccess(ctx)?<React.Suspense fallback={<p>Loading service billing queue…</p>}><ServiceBillingQueue {...{api,ctx,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='WIP recognition policies'&&canReadPolicies(ctx)?<React.Suspense fallback={<p>Loading WIP policies…</p>}><WipPolicyLibrary key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='Forecast loss queue'&&canReadPolicies(ctx)&&can(ctx,'contracts:read')?<React.Suspense fallback={<p>Loading forecast losses…</p>}><WipLossQueue key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='My recounts'?<React.Suspense fallback={<p>Loading recounts…</p>}><MyRecounts key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}}/></React.Suspense>:
      page==='Physical stock counts'&&can(ctx,'material-receipts:read')?<React.Suspense fallback={<p>Loading physical stock counts…</p>}><PhysicalStockCounts key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}}/></React.Suspense>:
      page==='Controller workpaper exceptions'&&canReadPolicies(ctx)&&can(ctx,'contracts:read')?<React.Suspense fallback={<p>Loading workpaper exceptions…</p>}><WipControllerExceptions key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='Controller handoff'&&canReadPolicies(ctx)&&can(ctx,'contracts:read')?<React.Suspense fallback={<p>Loading controller handoff…</p>}><WipControllerHandoff key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='Controller collection exceptions'&&availableExceptionKinds(ctx).length>0?<React.Suspense fallback={<p>Loading controller exceptions…</p>}><CollectionControllerExceptions key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}} onBack={()=>navigate('Jobs')} onJob={job=>{navigate('Jobs');setSelected(job);}}/></React.Suspense>:
      page==='Collection follow-up queue'&&allowedQueueKinds(ctx).length>0?<React.Suspense fallback={<p>Loading collection follow-ups…</p>}><CollectionFollowupQueue key={fingerprint(ctx)} {...{api,ctx,scope,onFailure}} onBack={()=>navigate('Jobs')} onJob={job=>{navigate('Jobs');setSelected(job);}}/></React.Suspense>:
      page==='Service dispatch'&&can(ctx,'jobs:read')?<React.Suspense fallback={<p>Loading dispatch…</p>}><ServiceDispatch {...{api,ctx,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='Warranty work queue'&&can(ctx,'jobs:read')&&can(ctx,'properties:read')?<React.Suspense fallback={<p>Loading work queue…</p>}><RoofProgramWork key={page} program="warranty" title={page} {...{api,ctx,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='Agreement work queue'&&can(ctx,'jobs:read')&&can(ctx,'properties:read')?<React.Suspense fallback={<p>Loading work queue…</p>}><RoofProgramWork key={page} program="agreements" title={page} {...{api,ctx,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='Maintenance visits'&&can(ctx,'jobs:read')&&can(ctx,'properties:read')?<React.Suspense fallback={<p>Loading maintenance visits…</p>}><MaintenanceVisits {...{api,ctx,onFailure}} onBack={()=>navigate('Jobs')}/></React.Suspense>:
      page==='Search'?<WorkspaceSearch key={fingerprint(ctx)+':'+searchRevision} query={search} {...{ctx,api,onFailure}} onOpen={openSearchResult}/>:
      page==='Bulk transfer'?<React.Suspense fallback={<p>Loading import and export…</p>}><BulkTransferWorkspace key={fingerprint(ctx)} {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Takeoffs'?<React.Suspense fallback={<p>Loading takeoffs…</p>}><TakeoffsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Purchasing'?<React.Suspense fallback={<p>Loading purchasing…</p>}><PurchasingWorkspace {...{api,ctx,onFailure}} onReceive={id=>{navigate('Material receipts');setOperationSource(id);}}/></React.Suspense>:
      page==='Operating budgets'?<React.Suspense fallback={<p>Loading operating budgets…</p>}><OperatingBudgetsWorkspace key={fingerprint(ctx)} {...{api,ctx,onFailure,scope}}/></React.Suspense>:
      page==='Comparative statements'?<React.Suspense fallback={<p>Loading comparative statements…</p>}><ComparativeStatementsWorkspace key={fingerprint(ctx)} {...{api,ctx,onFailure,scope}}/></React.Suspense>:
      page==='Management statements'?<React.Suspense fallback={<p>Loading management statements…</p>}><ManagementStatementsWorkspace key={fingerprint(ctx)} {...{api,ctx,onFailure,scope}}/></React.Suspense>:
      page==='Group reporting'?<React.Suspense fallback={<p>Loading group reporting…</p>}><GroupReportingWorkspace key={fingerprint(ctx)} jobs={data.jobs} {...{api,ctx,onFailure}}/></React.Suspense>:
      ['Cash forecast','Cash preparation'].includes(page)?<React.Suspense fallback={<p>Loading cash workspace…</p>}><CashWorkspace key={JSON.stringify([fingerprint(ctx),page,cashInvoice?.invoiceVersionId])} initialInvoice={cashInvoice} initialSection={cashInvoice||page==='Cash preparation'?'payments':'forecast'} jobs={data.jobs} {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Opening balances'?<React.Suspense fallback={<p>Loading opening balances…</p>}><OpeningBalancesWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Supplier statements'?<React.Suspense fallback={<p>Loading supplier statements…</p>}><SupplierStatementsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Bank review'?<React.Suspense fallback={<p>Loading bank review…</p>}><BankReviewWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Bank adjustments'?<React.Suspense fallback={<p>Loading bank adjustments…</p>}><BankAdjustmentsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Bank adjustment ledger'?<React.Suspense fallback={<p>Loading bank adjustment ledger…</p>}><BankAdjustmentShadowWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Bank preparation'?<React.Suspense fallback={<p>Loading bank preparation…</p>}><BankPreparationWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Customer statements'?<React.Suspense fallback={<p>Loading customer statements…</p>}><CustomerStatementsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Cash shadow ledger'?<React.Suspense fallback={<p>Loading cash ledger…</p>}><CashShadowWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Supplier payments'?<React.Suspense fallback={<p>Loading supplier payments…</p>}><SupplierPaymentsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Supplier payment ledger'?<React.Suspense fallback={<p>Loading supplier payment ledger…</p>}><SupplierPaymentShadowWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Customer AR ledger'?<React.Suspense fallback={<p>Loading customer AR ledger…</p>}><CustomerArWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Customer billing'?<React.Suspense fallback={<p>Loading customer billing…</p>}><CustomerBillingWorkspace {...{api,ctx,onFailure}} onApplyInvoice={pin=>{navigate('Cash forecast');setCashInvoice(pin);}}/></React.Suspense>:
      page==='Shadow ledger'?<React.Suspense fallback={<p>Loading shadow ledger…</p>}><ShadowLedgerWorkspace initialPayable={postingSource} {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Bills & credits'?<React.Suspense fallback={<p>Loading supplier preparation…</p>}><PayablesWorkspace onPreparePosting={source=>{navigate('Shadow ledger');setPostingSource(source);}} {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Financial foundation'?<React.Suspense fallback={<p>Loading financial foundation…</p>}><FinancialFoundationWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Accounting handoff'?<React.Suspense fallback={<p>Loading accounting handoff…</p>}><AccountingHandoffWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Job costs'?<React.Suspense fallback={<p>Loading job costs…</p>}><JobCostsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Progress & closeout'?<React.Suspense fallback={<p>Loading progress and closeout…</p>}><CompletionWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Field records'?<React.Suspense fallback={<p>Loading field records…</p>}><FieldWorkspace key={JSON.stringify([fingerprint(ctx),operationSource])} initialVisit={operationSource} leaveGuard={fieldLeaveGuard} {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Production'?<React.Suspense fallback={<p>Loading production…</p>}><ProductionWorkspace {...{api,ctx,onFailure}} onField={visit=>{navigate('Field records');setOperationSource(visit);}}/></React.Suspense>:
      page==='Delivery resolution'?<React.Suspense fallback={<p>Loading delivery resolution…</p>}><DeliveryResolutionWorkspace key={JSON.stringify([fingerprint(ctx),operationSource])} {...{api,ctx,onFailure}} initialReceiptId={operationSource}/></React.Suspense>:
      page==='Material receipts'?<React.Suspense fallback={<p>Loading material receipts…</p>}><MaterialReceiptsWorkspace key={JSON.stringify([fingerprint(ctx),operationSource])} {...{api,ctx,onFailure}} initialIssueId={operationSource}
        onResolve={id=>{navigate('Delivery resolution');setOperationSource(id);}}/></React.Suspense>:
      page==='Contracts'?<React.Suspense fallback={<p>Loading contracts…</p>}><ContractSections key={JSON.stringify([fingerprint(ctx),contractTarget])} {...{api,ctx,data,onFailure}} initialTarget={contractTarget}
        onReturnClaim={target=>{navigate('Insurance claims');setClaimJobId(target.jobId);setClaimReturn(target);}} onOpenJob={id=>{navigate('Jobs');void load(id);}}/></React.Suspense>:
      page==='Deliveries'?<React.Suspense fallback={<p>Loading delivery workspace…</p>}><DeliveriesWorkspace initialProposal={deliverySource} {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Proposals'?<ProposalsWorkspace onPrepareDelivery={record=>{navigate('Deliveries');setDeliverySource({id:record.id,revision:record.revision});}} initialEstimate={proposalSource} {...{api,ctx,onFailure}}/>:
      page==='Estimates'?<EstimatesWorkspace onPrepareProposal={record=>{navigate('Proposals');setProposalSource({id:record.id,revision:record.revision});}} {...{api,ctx,data,onFailure}}/>:
      page==='Inspections'?<InspectionsWorkspace {...{api,ctx,scope,data,onFailure}}/>:
      page==='Insurance claims'?<React.Suspense fallback={<p>Loading insurance claims…</p>}><ClaimsWorkspace key={JSON.stringify([fingerprint(ctx),claimJobId,claimReturn?.claimId])} {...{api,ctx,data,onFailure}} initialJobId={claimJobId} initialClaimId={claimReturn?.claimId}
        onOpenContracts={target=>{navigate('Contracts');setContractTarget(target);}} onRefreshWorkspace={()=>load()}/></React.Suspense>:
      page==='Leads'?<LeadsWorkspace {...{api,ctx,scope,data,onFailure}} initialLeadId={leadTarget} RecordForm={CreateRecord} onRecord={rememberRecord}/>:
       page==='Settings'?<><section className="card padded"><h2>Current access</h2><p>Company: {scope?.entities?.[0]?.name}</p><p>Branches: {scope?.branches?.map(b=>b.name).join(', ')||'None'}</p><p>Permissions come from your current server assignment.</p><div className="protected-grants">{ctx.grants.map(g=><span className="badge" key={g}>{g}</span>)}</div><Notice>The accounting demo is separate from these operational records. Your administrator controls company and branch assignments.</Notice></section><React.Suspense fallback={<p>Loading workspace feature entitlements…</p>}><TenantEntitlementsPanel api={api}/></React.Suspense></>:
      page==='Overview'?<><OperatingBaselines key={fingerprint(ctx)} {...{api,scope,ctx,onFailure}}/><CompanyStart {...{ctx,scope,api,onFailure,navigate}}/><FreshStartFinance {...{ctx,navigate}}/><FirstJobSetup key={fingerprint(ctx)} {...{ctx,scope,data,api,onFailure}} selection={firstSelection} setSelection={setFirstSelection}
        RecordForm={CreateRecord} onRecord={rememberRecord}
        onOpenJob={id=>{navigate('Jobs');void load(id);}}/><OverviewWorkspace {...{ctx,data,api,navigate,onFailure}} onOpenLead={openFollowupLead}/></>:
      type?<section className="card padded"><div className="section-head"><h2>{page}</h2>{allowedCreate&&<button className="button primary" disabled={dependencyMissing} onClick={()=>setForm(type)}><Plus size={16}/>New {singular[type]}</button>}</div>{type==='jobs'&&can(ctx,'jobs:read')&&<nav className="protected-actions" aria-label="Job work queues">{can(ctx,'material-receipts:read')&&<button className="button secondary" onClick={()=>navigate('Physical stock counts')}>Physical stock counts</button>}{canReadPolicies(ctx)&&can(ctx,'contracts:read')&&<button className="button secondary" onClick={()=>navigate('Controller handoff')}>Controller handoff</button>}{canReadPolicies(ctx)&&can(ctx,'contracts:read')&&<button className="button secondary" onClick={()=>navigate('Controller workpaper exceptions')}>Controller workpaper exceptions</button>}{canReadPolicies(ctx)&&can(ctx,'contracts:read')&&<button className="button secondary" onClick={()=>navigate('Forecast loss queue')}>Forecast loss queue</button>}{canReadPolicies(ctx)&&<button className="button secondary" onClick={()=>navigate('WIP recognition policies')}>WIP recognition policies</button>}{availableExceptionKinds(ctx).length>0&&<button className="button secondary" onClick={()=>navigate('Controller collection exceptions')}>Controller collection exceptions</button>}{allowedQueueKinds(ctx).length>0&&<button className="button secondary" onClick={()=>navigate('Collection follow-up queue')}>Collection follow-up queue</button>}{type==='jobs'&&billingQueueAccess(ctx)&&<button className="button secondary" onClick={()=>navigate('Service billing queue')}>Service billing queue</button>}{type==='jobs'&&can(ctx,'jobs:read')&&<button className="button secondary" onClick={()=>navigate('Service dispatch')}>Service dispatch</button>}{type==='jobs'&&can(ctx,'jobs:read')&&can(ctx,'properties:read')&&<button className="button secondary" onClick={()=>navigate('Maintenance visits')}>Maintenance visits</button>}{can(ctx,'properties:read')&&<button className="button secondary" onClick={()=>navigate('Warranty work queue')}>Warranty work queue</button>}{can(ctx,'properties:read')&&<button className="button secondary" onClick={()=>navigate('Agreement work queue')}>Agreement work queue</button>}</nav>}{dependencyMissing&&allowedCreate&&<Notice>Create the required customer and property records, and confirm branch access, before continuing.</Notice>}{!can(ctx,type+':read')?<Notice>This session does not permit reading {type}.</Notice>:rows.length===0?<div className="protected-empty"><HardHat/><h3>{search?'No matching records':'No '+type+' yet'}</h3><p>{search?'Try a different name or job number.':'New records will appear here after they are saved.'}</p></div>:<div className="protected-records">{visibleRows.map(r=><article key={r.id}><div><strong>{r.displayName??r.addressLine1??r.name}</strong><p>{type==='properties'?`${r.city}, ${r.stateCode} ${r.postalCode}`:type==='jobs'?`${r.number} · ${r.state}`:`Revision ${r.revision}`}</p></div>{type==='jobs'?<button className="button secondary" onClick={()=>setSelected(r)}>Open job</button>:<span className="protected-record-id">{r.id.slice(0,8)}</span>}</article>)}</div>}{rows.length>pageSize&&<nav className="protected-actions" aria-label={page+' pages'}><button className="button secondary" disabled={visiblePage===0} onClick={()=>setRecordPage(0)}>First page</button><button className="button secondary" disabled={visiblePage===0} onClick={()=>setRecordPage(visiblePage-1)}>Previous page</button><span aria-live="polite">Showing {visiblePage*pageSize+1}–{Math.min((visiblePage+1)*pageSize,rows.length)} of {rows.length.toLocaleString()} loaded records</span><button className="button secondary" disabled={visiblePage>=totalPages-1} onClick={()=>setRecordPage(visiblePage+1)}>Next page</button><button className="button secondary" disabled={visiblePage>=totalPages-1} onClick={()=>setRecordPage(totalPages-1)}>Last page</button></nav>}</section>:null}
      </>}
    </main>
  </div>;
}
class ProtectedBoundary extends React.Component {
  state={failed:false};static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<main className="protected-main without-navigation"><section className="card padded protected-gate"><h1>The workspace could not be displayed</h1><p>Reload to verify your session again.</p><button className="button primary" onClick={()=>location.reload()}>Reload workspace</button></section></main>:this.props.children;}
}
export default function ProtectedWorkspace(){return <ProtectedBoundary><Workspace/></ProtectedBoundary>;}




