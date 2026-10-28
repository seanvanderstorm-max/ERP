const CashShadowWorkspace=React.lazy(()=>import('./CashShadowWorkspace.jsx'));
const CustomerStatementsWorkspace=React.lazy(()=>import('./CustomerStatementsWorkspace.jsx'));
const OpeningBalancesWorkspace=React.lazy(()=>import('./OpeningBalancesWorkspace.jsx'));
const CashPreparationWorkspace=React.lazy(()=>import('./CashPreparationWorkspace.jsx'));
const SupplierPaymentsWorkspace=React.lazy(()=>import('./SupplierPaymentsWorkspace.jsx'));
const SupplierPaymentShadowWorkspace=React.lazy(()=>import('./SupplierPaymentShadowWorkspace.jsx'));
const CustomerArWorkspace=React.lazy(()=>import('./CustomerArWorkspace.jsx'));
const CustomerBillingWorkspace=React.lazy(()=>import('./CustomerBillingWorkspace.jsx'));
const ShadowLedgerWorkspace=React.lazy(()=>import('./ShadowLedgerWorkspace.jsx'));
const PayablesWorkspace=React.lazy(()=>import('./PayablesWorkspace.jsx'));
const FinancialFoundationWorkspace=React.lazy(()=>import('./FinancialFoundationWorkspace.jsx'));
import React,{useState,useEffect,useRef,useCallback} from 'react';
import {RoofUsHeader,RoofUsNavigation} from './RoofUsWorkspace.jsx';
import {WorkspaceApi,WorkspaceError} from './lib/workspace-api.mjs';
import {ShieldCheck,LogOut,RefreshCw,Plus,HardHat,Users,Building2,FileText,ArrowLeft,LockKeyhole} from 'lucide-react';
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
const ContractsWorkspace=React.lazy(()=>import('./ContractsWorkspace.jsx'));
const JobContractHandoff=React.lazy(()=>import('./ContractsWorkspace.jsx').then(m=>({default:m.JobContractHandoff})));
const DeliveriesWorkspace=React.lazy(()=>import('./DeliveriesWorkspace.jsx'));
import ProposalsWorkspace from './ProposalsWorkspace.jsx';
import EstimatesWorkspace from './EstimatesWorkspace.jsx';

const empty=()=>({customers:[],properties:[],jobs:[]});
const fingerprint=ctx=>JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants]);
const can=(ctx,action)=>!!ctx?.grants.includes(action);
const Label=({children})=><span className="protected-label">{children}</span>;
const Notice=({children,error=false})=><div className={`protected-notice ${error?'is-error':''}`} role={error?'alert':'status'}>{children}</div>;
const message=error=>error.status===409?'This record changed. Refresh and review the latest version before trying again.':error.message;

function CreateRecord({type,data,scope,api,onSaved,onCancel,onFailure}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(null),[uncertain,setUncertain]=useState(false),[customer,setCustomer]=useState(data.customers[0]?.id??'');
  const pending=useRef(),heading=useRef();useEffect(()=>heading.current?.focus(),[]);
  const singular={customers:'customer',properties:'property',jobs:'job'}[type];
  async function submit(event){event.preventDefault();setError(null);setBusy(true);
    if(!pending.current){const fields=Object.fromEntries(new FormData(event.currentTarget));pending.current={payload:fields,key:crypto.randomUUID()};}
    try{const result=await api.create(type,pending.current.payload,pending.current.key);pending.current=null;onSaved(type==='jobs'?result.record.id:undefined);}
    catch(e){setError(message(e));setUncertain(e.status>=500);if(e.status<500)pending.current=null;onFailure(e);}
    finally{setBusy(false);}
  }
  const locked=busy||uncertain;
  return <section className="card padded protected-form"><h2 ref={heading} tabIndex={-1}>New {singular}</h2><p>Create a canonical {singular} in this workspace.</p>
    {error&&<Notice error>{error}{uncertain&&' The request may have completed. Retry the same save to confirm.'}</Notice>}
    <form onSubmit={submit}>
      <fieldset disabled={locked}>
      {type==='customers'?<label><Label>Customer name</Label><input name="displayName" required maxLength={200}/></label>:<>
        <label><Label>Customer</Label><select aria-label="Customer" name="customerId" value={customer} onChange={e=>setCustomer(e.target.value)} required><option value="">Choose a customer</option>{data.customers.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select></label>
        {type==='properties'?<><label><Label>Street address</Label><input name="addressLine1" required maxLength={250}/></label><div className="protected-form-row"><label><Label>City</Label><input name="city" required maxLength={120}/></label><label><Label>State code</Label><input name="stateCode" required maxLength={2} pattern="[A-Z]{2}" defaultValue="TX"/></label><label><Label>ZIP code</Label><input name="postalCode" required maxLength={20} inputMode="text"/></label></div></>:<>
          <label><Label>Property</Label><select aria-label="Property" name="propertyId" key={customer} required defaultValue=""><option value="">Choose this customer’s property</option>{data.properties.filter(p=>p.customerId===customer).map(p=><option key={p.id} value={p.id}>{p.addressLine1}, {p.city}</option>)}</select></label>
          <label><Label>Branch</Label><select aria-label="Branch" name="branchId" required>{scope.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label><Label>Job name</Label><input name="name" required maxLength={200}/></label><label><Label>Job number</Label><input name="number" required maxLength={64}/></label><input type="hidden" name="state" value="draft"/>
        </>}
      </>}
      </fieldset>
      <div className="protected-actions"><button className="button primary" disabled={busy}>{busy?'Saving…':uncertain?'Retry save':`Save ${singular}`}</button><button type="button" className="button secondary" disabled={locked} onClick={onCancel}>Cancel</button></div>
    </form></section>;
}

function JobEditor({job,ctx,api,onSaved,onFailure}){
  const [error,setError]=useState(null),[busy,setBusy]=useState(false),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);const pending=useRef();
  async function submit(event){event.preventDefault();setBusy(true);setError(null);
    pending.current??={payload:Object.fromEntries(new FormData(event.currentTarget)),revision:job.revision};
    try{await api.edit('jobs',job.id,pending.current.payload,pending.current.revision);onSaved(job.id);}
    catch(e){setError(message(e));setConflict(e.status===409);setUncertain(e.status>=500);if(e.status<500)pending.current=null;onFailure(e);}
    finally{setBusy(false);}
  }
  return <section className="card padded"><div className="section-head"><h2>Job details</h2><span className="badge">Revision {job.revision}</span></div><p>Number {job.number} · {job.state}</p>
    {can(ctx,'jobs:update')?<form onSubmit={submit}>{error&&<Notice error>{error}</Notice>}<fieldset disabled={busy||conflict||uncertain}><label><Label>Job name</Label><input name="name" required maxLength={200} defaultValue={job.name}/></label><label><Label>Job state</Label><select aria-label="Job state" name="state" defaultValue={job.state}><option value="draft">Draft</option><option value="ready">Ready</option><option value="archived">Archived</option></select></label></fieldset><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry changes':'Save changes'}</button>{conflict&&<button type="button" className="button secondary" onClick={()=>onSaved(job.id)}>Refresh and review</button>}</div></form>:<Notice>This session can view this job. Editing is not permitted.</Notice>}
  </section>;
}

function Workspace(){
  const api=useRef(new WorkspaceApi()).current;
  const [ctx,setCtx]=useState(null),[scope,setScope]=useState(null),[data,setData]=useState(empty),[status,setStatus]=useState('loading'),[error,setError]=useState(''),[page,setPage]=useState('Overview'),[selected,setSelected]=useState(null),[form,setForm]=useState(null),[search,setSearch]=useState(''),[searchOpen,setSearchOpen]=useState(false),[mobile,setMobile]=useState(false),[notice,setNotice]=useState('');
  const generation=useRef(0),current=useRef(null),heading=useRef(),activeAt=useRef(Date.now()),checking=useRef(false);
  const clearPrivate=useCallback(()=>{setData(empty());setScope(null);setSelected(null);setForm(null);setSearch('');setNotice('');setMobile(false);setSearchOpen(false);},[]);
  const fail=useCallback(e=>{
    if(e.status===401){const wasSignedIn=!!current.current;generation.current++;api.clear();current.current=null;setCtx(null);clearPrivate();setError('');setStatus(wasSignedIn?'expired':'signed-out');}
  },[api,clearPrivate]);
  const load=useCallback(async(keepJobId)=>{
    const version=++generation.current;setStatus('loading');setError('');clearPrivate();
    try{const identity=await api.session();const organization=await api.scope();
      const pairs=await Promise.all(['customers','properties','jobs'].map(async type=>[type,can(identity,type+':read')?await api.list(type):[]]));
      if(version!==generation.current)return;
      const records=Object.fromEntries(pairs);current.current=identity;setCtx(identity);setScope(organization);setData(records);setStatus('ready');if(keepJobId)setSelected(records.jobs.find(j=>j.id===keepJobId)??null);
    }catch(e){if(version!==generation.current)return;if(e.status===401)fail(e);else{setError(message(e));setStatus(e.status===403?'forbidden':'error');}}
  },[api,clearPrivate,fail]);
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
  useEffect(()=>{heading.current?.focus();},[page,selected?.id,form,status]);
  function navigate(target){setPage(target);setSelected(null);setForm(null);setSearch('');setSearchOpen(false);setMobile(false);setNotice('');}
  async function logout(){try{await api.logout();generation.current++;current.current=null;setCtx(null);clearPrivate();setStatus('signed-out');}catch(e){if(e.status===401)fail(e);else{generation.current++;clearPrivate();setError('Sign-out could not be confirmed. Retry before leaving this device.');setStatus('error');}}}
  const type={Customers:'customers',Properties:'properties',Jobs:'jobs'}[page];
  const rows=type?(data[type]??[]).filter(r=>JSON.stringify(Object.values(r).filter(v=>typeof v==='string')).toLowerCase().includes(search.toLowerCase())):[];
  const allowedCreate=type&&can(ctx,type+':create');
  const ready=!!ctx&&status==='ready';
  const dependencyMissing=type==='properties'?!data.customers.length:type==='jobs'?!data.customers.length||!data.properties.length||!scope?.branches.length:false;
  const singular={customers:'customer',properties:'property',jobs:'job'};
  const label=selected?selected.name:form?`New ${singular[form]}`:page==='Overview'?'Your workspace':page==='Settings'?'Access & session':page;
  return <div className="dark-shell protected-shell">
    <a className="protected-skip" href="#workspace-content">Skip to content</a>
    <RoofUsHeader profileName={ctx?'Workspace member':'RoofUs workspace'} profileRole={ctx?'Authenticated session':'Sign in to continue'} avatar="RU" showNotifications={false} search={search} searchDisabled={!ready} onSearch={value=>{setSearch(value);setPage('Jobs');setSelected(null);setForm(null);}} searchOpen={searchOpen} onToggleSearch={value=>{setSearchOpen(value);setMobile(false);}} onAccount={()=>navigate('Settings')} onHome={()=>navigate('Overview')} mobileOpen={mobile} onToggleMenu={()=>setMobile(!mobile)}/>
    {ctx&&<RoofUsNavigation protectedMode workspaceName={scope?.entities?.[0]?.name??'Your workspace'} page={selected?'Job workspace':page} navigate={navigate} mobileOpen={mobile} onClose={()=>setMobile(false)} onCompany={()=>navigate('Settings')} onHelp={()=>{setNotice('Records and document access are controlled by your workspace permissions. Contact your administrator for access changes.');setMobile(false);}}/>}
    <main id="workspace-content" className={`protected-main ${ctx?'':'without-navigation'}`} tabIndex={-1}>
      {status==='loading'?<section className="card padded protected-gate"><ShieldCheck/><h1 ref={heading} tabIndex={-1}>Opening your workspace…</h1><p>Verifying your session and permitted records.</p></section>:
      ['signed-out','expired'].includes(status)?<section className="card padded protected-gate"><LockKeyhole/><div className="eyebrow">ROOFUS · OPERATIONS</div><h1 ref={heading} tabIndex={-1}>{status==='expired'?'Your session has ended':'One workspace. Every roof.'}</h1><p>{status==='expired'?'Sign in again to continue. Private records have been cleared from this screen.':'Sign in to access your company’s customers, properties, jobs and private documents.'}</p><a className="button primary" href="/auth/login">Sign in to RoofUs</a><a className="protected-demo-link" href="/demo">Explore the separate sample accounting demo</a></section>:
      status==='error'||status==='forbidden'?<section className="card padded protected-gate"><ShieldCheck/><h1 ref={heading} tabIndex={-1}>{status==='forbidden'?'Workspace access is restricted':'Workspace unavailable'}</h1><Notice error>{error}</Notice><div className="protected-actions"><button className="button primary" onClick={()=>load()}>Retry workspace</button>{ctx&&<button className="button secondary" onClick={logout}>Retry sign out</button>}</div><a className="protected-demo-link" href="/demo">Open the separate sample demo</a></section>:
      <><div className="protected-heading"><div><div className="eyebrow">{scope?.entities?.[0]?.name} · OPERATIONS</div><h1 ref={heading} tabIndex={-1}>{label}</h1><p>{selected?`Canonical job · ${selected.number}`:'Your permitted records, retrieved from the workspace service.'}</p></div><div className="protected-actions"><button className="button secondary" onClick={()=>load(selected?.id)}><RefreshCw size={15}/>Refresh workspace</button><button className="button secondary" onClick={logout}><LogOut size={15}/>Sign out</button></div></div>
      {notice&&<Notice>{notice}</Notice>}
      {form?<CreateRecord key={form} type={form} data={data} scope={scope} api={api} onSaved={jobId=>{if(jobId)setPage('Jobs');void load(jobId);}} onCancel={()=>setForm(null)} onFailure={onFailure}/>:
      selected?<><button className="text-button" onClick={()=>setSelected(null)}><ArrowLeft size={15}/>Back to jobs</button>{['contracts:read','jobs:read','deliveries:read','proposals:read','estimates:read','inspections:read','customers:read','properties:read'].every(g=>can(ctx,g))&&<React.Suspense fallback={<p>Loading contract handoff…</p>}><JobContractHandoff job={selected} {...{api,ctx,onFailure}}/></React.Suspense>}<JobEditor key={selected.id+'-'+selected.revision} job={selected} ctx={ctx} api={api} onSaved={load} onFailure={onFailure}/>{can(ctx,'documents:read')?<Documents key={selected.id+'-'+selected.revision} owner={selected} uploadAllowed={selected.state!=="archived"} ctx={ctx} api={api} onFailure={onFailure}/>:<Notice>This session does not permit private document access.</Notice>}</>:
      page==='Takeoffs'?<React.Suspense fallback={<p>Loading takeoffs…</p>}><TakeoffsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Purchasing'?<React.Suspense fallback={<p>Loading purchasing…</p>}><PurchasingWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Opening balances'?<React.Suspense fallback={<p>Loading opening balances…</p>}><OpeningBalancesWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Customer statements'?<React.Suspense fallback={<p>Loading customer statements…</p>}><CustomerStatementsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Cash shadow ledger'?<React.Suspense fallback={<p>Loading cash ledger…</p>}><CashShadowWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Supplier payments'?<React.Suspense fallback={<p>Loading supplier payments…</p>}><SupplierPaymentsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Supplier payment ledger'?<React.Suspense fallback={<p>Loading supplier payment ledger…</p>}><SupplierPaymentShadowWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Cash preparation'?<React.Suspense fallback={<p>Loading cash preparation…</p>}><CashPreparationWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Customer AR ledger'?<React.Suspense fallback={<p>Loading customer AR ledger…</p>}><CustomerArWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Customer billing'?<React.Suspense fallback={<p>Loading customer billing…</p>}><CustomerBillingWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Shadow ledger'?<React.Suspense fallback={<p>Loading shadow ledger…</p>}><ShadowLedgerWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Bills & credits'?<React.Suspense fallback={<p>Loading supplier preparation…</p>}><PayablesWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Financial foundation'?<React.Suspense fallback={<p>Loading financial foundation…</p>}><FinancialFoundationWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Accounting handoff'?<React.Suspense fallback={<p>Loading accounting handoff…</p>}><AccountingHandoffWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Job costs'?<React.Suspense fallback={<p>Loading job costs…</p>}><JobCostsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Progress & closeout'?<React.Suspense fallback={<p>Loading progress and closeout…</p>}><CompletionWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Field records'?<React.Suspense fallback={<p>Loading field records…</p>}><FieldWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Production'?<React.Suspense fallback={<p>Loading production…</p>}><ProductionWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Delivery resolution'?<React.Suspense fallback={<p>Loading delivery resolution…</p>}><DeliveryResolutionWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Material receipts'?<React.Suspense fallback={<p>Loading material receipts…</p>}><MaterialReceiptsWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Contracts'?<React.Suspense fallback={<p>Loading contracts…</p>}><ContractsWorkspace {...{api,ctx,onFailure}} onOpenJob={id=>{setPage('Jobs');void load(id);}}/></React.Suspense>:
      page==='Deliveries'?<React.Suspense fallback={<p>Loading delivery workspace…</p>}><DeliveriesWorkspace {...{api,ctx,onFailure}}/></React.Suspense>:
      page==='Proposals'?<ProposalsWorkspace {...{api,ctx,onFailure}}/>:
      page==='Estimates'?<EstimatesWorkspace {...{api,ctx,data,onFailure}}/>:
      page==='Inspections'?<InspectionsWorkspace {...{api,ctx,scope,data,onFailure}}/>:
      page==='Leads'?<LeadsWorkspace {...{api,ctx,scope,data,onFailure}}/>:
      page==='Settings'?<section className="card padded"><h2>Current access</h2><p>Company: {scope?.entities?.[0]?.name}</p><p>Branches: {scope?.branches?.map(b=>b.name).join(', ')||'None'}</p><p>Permissions come from your current server assignment.</p><div className="protected-grants">{ctx.grants.map(g=><span className="badge" key={g}>{g}</span>)}</div><Notice>The accounting demo is separate from these operational records. Your administrator controls company and branch assignments.</Notice></section>:
      page==='Overview'?<><div className="protected-stats">{[['Customers','customers',Users],['Properties','properties',Building2],['Jobs','jobs',HardHat]].map(([name,key,Icon])=><button className="card padded" key={key} onClick={()=>navigate(name)}><Icon/><strong>{can(ctx,key+':read')?data[key].length:'—'}</strong><span>{name}</span></button>)}</div><section className="card padded protected-welcome"><div><ShieldCheck/><h2>Build from a shared record.</h2><p>Start with a customer and property, create the job, then keep its documents and versions together.</p><div className="protected-actions"><button className="button primary" onClick={()=>navigate('Jobs')}>Open jobs</button><a className="button secondary" href="/demo">Sample accounting demo</a></div></div><div className="protected-roadmap"><Label>COMING IN LATER PHASES</Label><p>Estimating · Purchasing · Field production</p><p>Accounting integration · Payroll · Advanced AI</p><small>These workflows are not connected to this operational workspace yet.</small></div></section></>:
      type?<section className="card padded"><div className="section-head"><h2>{page}</h2>{allowedCreate&&<button className="button primary" disabled={dependencyMissing} onClick={()=>setForm(type)}><Plus size={16}/>New {singular[type]}</button>}</div>{dependencyMissing&&allowedCreate&&<Notice>Create the required customer and property records, and confirm branch access, before continuing.</Notice>}{!can(ctx,type+':read')?<Notice>This session does not permit reading {type}.</Notice>:rows.length===0?<div className="protected-empty"><HardHat/><h3>{search?'No matching records':'No '+type+' yet'}</h3><p>{search?'Try a different name or job number.':'New records will appear here after they are saved.'}</p></div>:<div className="protected-records">{rows.map(r=><article key={r.id}><div><strong>{r.displayName??r.addressLine1??r.name}</strong><p>{type==='properties'?`${r.city}, ${r.stateCode} ${r.postalCode}`:type==='jobs'?`${r.number} · ${r.state}`:`Revision ${r.revision}`}</p></div>{type==='jobs'?<button className="button secondary" onClick={()=>setSelected(r)}>Open job</button>:<span className="protected-record-id">{r.id.slice(0,8)}</span>}</article>)}</div>}</section>:null}
      </>}
    </main>
  </div>;
}
class ProtectedBoundary extends React.Component {
  state={failed:false};static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<main className="protected-main without-navigation"><section className="card padded protected-gate"><h1>The workspace could not be displayed</h1><p>Reload to verify your session again.</p><button className="button primary" onClick={()=>location.reload()}>Reload workspace</button></section></main>:this.props.children;}
}
export default function ProtectedWorkspace(){return <ProtectedBoundary><Workspace/></ProtectedBoundary>;}




