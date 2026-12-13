import React,{useEffect,useRef,useState} from 'react';
import LazyDetails from './LazyDetails.mjs';

const labels={policy:'Bank policies',import:'Statement imports',reconciliation:'Reconciliation preparations'};
const singular={policy:'bank policy',import:'statement import',reconciliation:'reconciliation preparation'};
const money=value=>{const n=BigInt(value??'0'),a=n<0n?-n:n;return (n<0n?'-$':'$')+(a/100n)+'.'+(a%100n).toString().padStart(2,'0');};
const Notice=({children,error=false})=><div className={'protected-notice '+(error?'is-error':'')} role={error?'alert':'status'}>{children}</div>;
const downloadJSON=value=>{const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='RoofUs-private-bank-preparation.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
const accepted=records=>records.filter(r=>r.state==='accepted'&&r.effectiveVersionId);
const keyFor=j=>j.ledger+':'+j.journalId;

export default function BankPreparationWorkspace({api,ctx,onFailure}){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[record,setRecord]=useState(null),[versions,setVersions]=useState([]),[tab,setTab]=useState('policy'),[form,setForm]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[reason,setReason]=useState(''),[ack,setAck]=useState(false);
 const epoch=useRef(0),pending=useRef(null),mounted=useRef(true),can=action=>ctx.grants.includes('bank-preparation:'+action);
 async function load(id=null){const n=++epoch.current;setLoading(true);setError('');try{
  const [records,sources,jobs]=await Promise.all([api.bankPreparationRead(),api.bankPreparationRead('/sources'),api.list('jobs')]);
  const r=id?await api.bankPreparationRead('/'+id):null,v=r?await api.bankPreparationRead('/'+id+'/versions'):null;
  if(!mounted.current||n!==epoch.current)return;
  setData({records:records.records,sources,jobs});setRecord(r);if(r)setTab(r.kind);setVersions(v?.records??[]);setForm(null);setReason('');setAck(false);
 }catch(e){if(mounted.current&&n===epoch.current){setError(e.message);onFailure(e);}}finally{if(mounted.current&&n===epoch.current)setLoading(false);}}
 useEffect(()=>{mounted.current=true;if(can('read'))void load();else setLoading(false);return()=>{mounted.current=false;epoch.current++;};},[api,ctx]);
 async function run(action,payload,r=record){if(busy)return;pending.current??={action,payload,r,key:crypto.randomUUID()};setBusy(true);setError('');try{
  const p=pending.current,result=await api.bankPreparationCommand(p.action,p.payload,p.key,p.r);if(!mounted.current)return;pending.current=null;setUncertain(false);await load(result.record.id);
 }catch(e){if(mounted.current){setError(e.message);setUncertain(!e.status||e.status>=500);if(e.status&&e.status<500)pending.current=null;onFailure(e);}}finally{if(mounted.current)setBusy(false);}}
 if(!can('read'))return <Notice>Bank preparation access is required.</Notice>;
 if(!data||loading)return <>{error?<Notice error>{error}</Notice>:<Notice>Loading bank preparation…</Notice>}<button className="button secondary" disabled={loading} onClick={()=>load()}>Retry bank preparation</button></>;
 const blocked=busy||uncertain;
 function newDraft(){setRecord(null);setForm({title:'',documents:[],notes:'',...(tab==='policy'?{profileId:'',profileVersionId:'',chartId:'',chartVersionId:'',accountLabel:'',bankAccountCode:'',format:'roofus-bank-csv-v1',matchWindowDays:3}:tab==='import'?{policyId:'',policyVersionId:'',startsOn:data.sources.today,endsOn:data.sources.today,openingCents:'0',closingCents:'0',statementReference:'',sourceDocument:null}:{importId:'',importVersionId:'',bookOpeningCents:'0',matches:[],acknowledgeExceptions:false})});}
 return <>
  <Notice>Compare statement evidence against the practice cash, supplier payment and adjustment ledgers. A backdated entry can require a fresh review of an earlier period. Previously accepted comparisons preserve their original evidence.</Notice>
  {error&&<Notice error>{error}</Notice>}
  {uncertain&&<button className="button primary" disabled={busy} onClick={()=>run()}>Retry same bank command</button>}
  {form?<BankForm {...{api,data,form,blocked,tab,record,onFailure}} onCancel={()=>setForm(null)} onSave={value=>run(record?'update':'create',record?{data:value}:{kind:tab,data:value})}/>:record?<>
   <button className="text-button" disabled={blocked} onClick={()=>load()}>Back to bank preparation</button>
   <section className="card padded"><h2>{record.data.title}</h2><span className="badge">{record.state.replace('_',' ')} · v{record.revision}</span><BankFacts r={record}/><code className="delivery-hash">{record.sha256}</code>
    {record.state==='draft'&&can('write')&&<button className="button primary" disabled={blocked} onClick={()=>setForm(record.data)}>Edit bank draft</button>}
    <fieldset disabled={blocked}><label>Review reason<textarea aria-label="Bank preparation action reason" value={reason} onChange={e=>setReason(e.target.value)}/></label>
     {record.state==='in_review'&&<label className="crm-check"><input type="checkbox" aria-label="Acknowledge exact bank preparation basis" checked={ack} onChange={e=>setAck(e.target.checked)}/>I reviewed this exact frozen basis, its source evidence, proposed matches and remaining exceptions.</label>}
    </fieldset>
    <div className="protected-actions">{[['draft','submit','Submit for independent review'],['in_review','accept','Accept preparation'],['in_review','reject','Return for correction'],['accepted','revise','Reopen accepted preparation'],['in_review','revise','Revise bank basis'],['draft','void','Void unaccepted draft']].filter(([state,action])=>record.state===state&&can(['accept','reject'].includes(action)?'review':'write')&&!(action==='void'&&record.effectiveRevision)).map(([,action,label])=><button key={action} className="button secondary" disabled={blocked||!reason.trim()||action==='accept'&&(!ack||ctx.subject===record.preparedBy)} onClick={()=>run(action,{reason,...(action==='accept'?{sha256:record.sha256}:{})})}>{label}</button>)}</div>
    {can('export')&&record.state==='accepted'&&<button className="button secondary" disabled={blocked} onClick={async()=>{try{downloadJSON(await api.bankPreparationRead('/'+record.id+'/export'));}catch(e){setError(e.message);onFailure(e);}}}>Download private bank preparation JSON</button>}
   </section>
   <section className="card padded"><h3>Immutable bank preparation history</h3>{[...versions].reverse().map(v=><LazyDetails key={v.id} summary={'View bank version '+v.number}>{()=> <><p>{v.action} · {v.reason}</p><BankFacts r={v.snapshot}/></>}</LazyDetails>)}</section>
  </>:<section className="card padded"><h2>Bank preparation</h2><p>Declare a bank policy, import a statement, then prepare its reconciliation for review.</p>
   <div className="protected-actions" role="tablist" aria-label="Bank preparation record types">{Object.entries(labels).map(([kind,label])=><button key={kind} role="tab" aria-selected={tab===kind} className={'button '+(tab===kind?'primary':'secondary')} disabled={blocked} onClick={()=>setTab(kind)}>{label}</button>)}<button className="button secondary" disabled={blocked} onClick={()=>load()}>Refresh bank preparation</button></div>
   {can('write')&&<button className="button primary" disabled={blocked} onClick={newDraft}>New {singular[tab]}</button>}
   {data.records.filter(r=>r.kind===tab).map(r=><article className="payment-line" key={r.id}><strong>{r.data.title}</strong><p>{r.state.replace('_',' ')} · v{r.revision}{r.kind==='import'?' · '+r.data.startsOn+' through '+r.data.endsOn:''}</p><button className="button secondary" disabled={blocked} onClick={()=>load(r.id)}>Open bank record</button></article>)}
   {!data.records.some(r=>r.kind===tab)&&<p>No {labels[tab].toLowerCase()} yet.</p>}
  </section>}
 </>;
}

function BankFacts({r}){
 const p=r.packet,c=p.comparison,t=c?.totals,policy=r.kind==='policy'?r.data:p.policy?.snapshot?.data??p.import?.snapshot?.packet?.policy?.snapshot?.data;
 return <>
  <p>{singular[r.kind]} · USD · Preparation only · QuickBooks preparation profile</p>
  {policy&&<p>{policy.accountLabel} · Bank control {policy.bankAccountCode} · Declared mapping · Match window {policy.matchWindowDays} day{policy.matchWindowDays===1?'':'s'}</p>}
  {r.kind==='policy'&&<p>UTF-8 CSV · Header: <code style={{overflowWrap:'anywhere'}}>external_id,posted_date,description,amount_cents</code> · ISO dates · Positive deposits, negative withdrawals in whole cents · Up to 1 MiB and 1,000 rows</p>}
  {r.kind==='import'&&<>
   <p>Statement {r.data.statementReference} · {r.data.startsOn} through {r.data.endsOn}</p>
   <p>Declared opening {money(p.openingCents??r.data.openingCents)} · Imported movement {money(p.movementCents)} · Declared closing {money(p.closingCents??r.data.closingCents)}</p>
   <p>Statement control difference {money(p.bankControlDifferenceCents)} · {(p.lines??[]).length} imported lines · {p.duplicateLikeCount??0} repeated date, description and amount combinations to inspect</p>
   <code className="delivery-hash">Source SHA-256 {p.sourceSha256}</code>
   <LazyDetails summary="Inspect imported statement lines">{()=> <BankLines rows={p.lines??[]}/>}</LazyDetails>
  </>}
  {c&&<>
   <p>Comparison basis: {p.bookLedgerMode==='cash-payment-adjustment-v1'?'synthetic cash, supplier payments and bank adjustments':'retained legacy basis: synthetic cash and supplier payments'}.</p>
   <p>Statement period {p.import?.snapshot?.data?.startsOn} through {p.import?.snapshot?.data?.endsOn}</p>
   <p>Bank: declared opening {money(t.bankOpeningCents)} + movement {money(t.bankMovementCents)} = closing {money(t.bankClosingCents)} · Statement control difference {money(t.bankControlDifferenceCents)}</p>
   <p>Books: declared opening {money(t.bookOpeningCents)} + movement {money(t.bookMovementCents)} = closing {money(t.bookClosingCents)}</p>
   <p><strong>Bank less book difference {money(t.differenceCents)}</strong> · {(c.matches??[]).length} proposed matches · {(c.unmatchedBankLines??[]).length} unmatched bank lines · {(c.unmatchedBookRows??[]).length} unmatched book items · {c.exceptionCount} exceptions</p>
   <p>Prior-period items: {(c.priorBookRows??[]).length}. Their outstanding status is unknown and is not inferred from the declared book opening. Proposed matches leave every journal uncleared.</p>
   <LazyDetails summary="Inspect proposed matches">{()=> <>{(c.matches??[]).length?c.matches.map(m=><p key={m.lineId} style={{overflowWrap:'anywhere'}}>Line {m.lineId} → {m.ledger} journal {m.journalId}</p>):<p>No proposed matches.</p>}</>}</LazyDetails>
   <LazyDetails summary="Inspect unmatched bank lines">{()=> <BankLines rows={c.unmatchedBankLines??[]}/>}</LazyDetails>
   <LazyDetails summary="Inspect unmatched book items">{()=> <BookRows rows={c.unmatchedBookRows??[]}/>}</LazyDetails>
   <LazyDetails summary="Inspect prior-period book items">{()=> <BookRows rows={c.priorBookRows??[]}/>}</LazyDetails>
   <p>Exceptions acknowledged by preparer: {r.data.acknowledgeExceptions?'yes':'no'} · External reconciliation: unverified · Bank clearance: unverified</p>
  </>}
  <code className="delivery-hash">Basis {p.basisSha256}</code>
  <LazyDetails summary="Inspect frozen bank basis">{()=> <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(p,null,2)}</pre>}</LazyDetails>
 </>;
}
function BankLines({rows}){return rows.length?rows.map(l=><div className="payment-line" key={l.lineId}><strong>{l.postedDate} · {money(l.amountCents)}</strong><p>{l.description}</p><small style={{overflowWrap:'anywhere'}}>External ID {l.externalId} · Line {l.lineId}</small></div>):<p>No bank lines.</p>;}
function BookRows({rows}){return rows.length?rows.map(j=><div className="payment-line" key={keyFor(j)}><strong>{j.accountingDate} · {money(j.amountCents)} · {j.ledger}</strong><p>{j.reference??j.sourceId} · {j.kind}{j.reversedAtCutoff?' · reversed at cutoff':''}{j.reversedAfterCutoff?' · reversal after cutoff':''}{!j.eligible?' · ineligible for matching':''}</p><small style={{overflowWrap:'anywhere'}}>Journal {j.journalId} · {j.sourceStatus}</small></div>):<p>No book items.</p>;}

function BankForm({api,data,form,blocked,onSave,onCancel,tab,record,onFailure}){
 const [value,setValue]=useState(form),[formError,setFormError]=useState('');
 const set=(k,v)=>setValue(s=>({...s,[k]:v}));
 const sources=data.sources,finance=accepted(sources.finance??[]),policies=accepted(sources.records??[]).filter(r=>r.kind==='policy'),imports=accepted(sources.records??[]).filter(r=>r.kind==='import');
 const chart=finance.find(r=>r.id===value.chartId),selectedImport=imports.find(r=>r.id===value.importId),comparison=record?.packet?.comparison;
 const lines=(selectedImport?.effectiveVersionId===value.importVersionId?selectedImport?.packet?.lines:record?.packet?.import?.snapshot?.packet?.lines)??[],bookRows=comparison?.periodBookRows??[];
 const windowDays=(selectedImport?.effectiveVersionId===value.importVersionId?selectedImport?.packet?.policy?.snapshot?.data?.matchWindowDays:record?.packet?.import?.snapshot?.packet?.policy?.snapshot?.data?.matchWindowDays)??0;
 const profileOptions=finance.filter(r=>r.kind==='profile'),chartOptions=finance.filter(r=>r.kind==='chart'&&r.data.profileId===value.profileId&&r.data.profileVersionId===value.profileVersionId);
 const bankAccounts=(chart?.data?.accounts??[]).filter(a=>a.active&&a.postable&&a.type==='asset'&&a.control==='bank');
 const selectPin=(kind,id)=>{const r=(kind==='policy'?policies:imports).find(r=>r.id===id);setValue(s=>({...s,[kind+'Id']:id,[kind+'VersionId']:r?.effectiveVersionId??'',...(kind==='import'?{matches:[]}: {})}));};
 function setMatch(lineId,target){setValue(s=>({...s,matches:[...s.matches.filter(m=>m.lineId!==lineId),...(target?[{lineId,ledger:target.split(':')[0],journalId:target.split(':')[1]}]:[])]}));}
 const canSave=!!value.documents.length&&(tab==='policy'?!!value.profileId&&!!value.chartId&&!!value.bankAccountCode:tab==='import'?!!value.policyId&&!!value.sourceDocument:!!value.importId);
 return <section className="card padded"><h2>{record?'Edit':'New'} {singular[tab]}</h2>{formError&&<Notice error>{formError}</Notice>}
  <form className="protected-form" onSubmit={e=>{e.preventDefault();setFormError('');onSave(value);}}>
   <fieldset disabled={blocked}>
    <label>Title<input aria-label="Bank preparation title" maxLength={200} required value={value.title} onChange={e=>set('title',e.target.value)}/></label>
    {tab==='policy'?<>
     <label>Accepted financial profile<select aria-label="Bank policy profile" required disabled={!!record} value={value.profileId} onChange={e=>{const p=profileOptions.find(r=>r.id===e.target.value);setValue(s=>({...s,profileId:p?.id??'',profileVersionId:p?.effectiveVersionId??'',chartId:'',chartVersionId:'',bankAccountCode:''}));}}><option value="">Select accepted profile</option>{profileOptions.map(p=><option key={p.id} value={p.id}>{p.data.title} · v{p.effectiveRevision}</option>)}</select></label>
     {record&&<button className="button secondary" type="button" onClick={()=>{const p=profileOptions.find(p=>p.id===value.profileId);if(p)setValue(s=>({...s,profileVersionId:p.effectiveVersionId}));}}>Use current accepted profile version</button>}
     <label>Accepted chart<select aria-label="Bank policy chart" required value={value.chartId} onChange={e=>{const c=chartOptions.find(r=>r.id===e.target.value);setValue(s=>({...s,chartId:c?.id??'',chartVersionId:c?.effectiveVersionId??'',...(!record?{bankAccountCode:''}:{})}));}}><option value="">Select compatible accepted chart</option>{chartOptions.map(c=><option key={c.id} value={c.id}>{c.data.title} · v{c.effectiveRevision}</option>)}</select></label>
     {record&&<button className="button secondary" type="button" onClick={()=>{const c=chartOptions.find(c=>c.id===value.chartId);if(c)setValue(s=>({...s,chartVersionId:c.effectiveVersionId}));}}>Use current accepted chart version</button>}
     <label>Bank control<select aria-label="Bank policy control" required disabled={!!record} value={value.bankAccountCode} onChange={e=>set('bankAccountCode',e.target.value)}><option value="">Select active bank asset</option>{bankAccounts.map(a=><option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
     <label>Account label<input aria-label="Bank account label" maxLength={200} required value={value.accountLabel} onChange={e=>set('accountLabel',e.target.value)}/><small>Use an internal name. Keep account numbers and credentials out of this label.</small></label>
     <label>Candidate date window (days)<input aria-label="Bank match window days" type="number" min="0" max="10" step="1" required value={value.matchWindowDays} onChange={e=>set('matchWindowDays',e.target.value===''?'':Number(e.target.value))}/></label>
     <p>Import format: roofus-bank-csv-v1. Exact header: <code style={{overflowWrap:'anywhere'}}>external_id,posted_date,description,amount_cents</code>. ISO dates, positive deposits and negative withdrawals in whole cents.</p>
    </>:tab==='import'?<>
     <label>Accepted bank policy<select aria-label="Bank import policy" required disabled={!!record} value={value.policyId} onChange={e=>selectPin('policy',e.target.value)}><option value="">Select accepted policy</option>{policies.map(p=><option key={p.id} value={p.id}>{p.data.title} · {p.data.bankAccountCode} · v{p.effectiveRevision}</option>)}</select></label>
     {record&&<button className="button secondary" type="button" onClick={()=>selectPin('policy',value.policyId)}>Use current accepted policy version</button>}
     <label>Statement start<input aria-label="Bank statement start" type="date" required disabled={!!record} max={sources.today} value={value.startsOn} onChange={e=>set('startsOn',e.target.value)}/></label>
     <label>Statement end<input aria-label="Bank statement end" type="date" required disabled={!!record} min={value.startsOn} max={sources.today} value={value.endsOn} onChange={e=>set('endsOn',e.target.value)}/></label>
     <CentsInput label="Bank opening cents" title="Declared statement opening (whole cents)" value={value.openingCents} onChange={v=>set('openingCents',v)}/>
     <CentsInput label="Bank closing cents" title="Declared statement closing (whole cents)" value={value.closingCents} onChange={v=>set('closingCents',v)}/>
     <label>Statement reference<input aria-label="Bank statement reference" maxLength={200} required value={value.statementReference} onChange={e=>set('statementReference',e.target.value)}/></label>
     <p>Upload the normalized UTF-8 CSV in Jobs → private documents, then select its exact current version below. Up to 1 MiB and 1,000 lines. The server parses the stored bytes and checks statement totals and duplicate identifiers.</p>
    </>:<>
     <label>Accepted statement import<select aria-label="Bank reconciliation import" required disabled={!!record} value={value.importId} onChange={e=>selectPin('import',e.target.value)}><option value="">Select accepted statement</option>{imports.map(i=><option key={i.id} value={i.id}>{i.data.title} · {i.data.startsOn}–{i.data.endsOn} · v{i.effectiveRevision}</option>)}</select></label>
     {record&&<button className="button secondary" type="button" onClick={()=>selectPin('import',value.importId)}>Use current accepted import version</button>}
     <CentsInput label="Book opening cents" title="Separately declared book opening (whole cents)" value={value.bookOpeningCents} onChange={v=>set('bookOpeningCents',v)}/>
     <p>The book opening is a declaration. Prior outstanding items are not inferred. Save the draft to inspect the current comparison, then edit it to propose individual matches.</p>
     {record&&<section aria-label="Proposed bank matches"><h3>Proposed matches</h3><p>Choose each match explicitly. Suggestions only compare amounts and dates. Each journal and bank line may be used once.</p>{lines.map(l=>{const existing=value.matches.find(m=>m.lineId===l.lineId),suggestion=comparison?.suggestions?.find(s=>s.lineId===l.lineId),candidateKeys=new Set((suggestion?.candidates??[]).map(keyFor)),used=new Set(value.matches.filter(m=>m.lineId!==l.lineId).map(keyFor));return <div className="payment-line" key={l.lineId}><strong>{l.postedDate} · {l.description} · {money(l.amountCents)}</strong><p>{candidateKeys.size} suggested candidate{candidateKeys.size===1?'':'s'}</p><label>Book entry<select aria-label={'Bank match '+l.externalId} value={existing?keyFor(existing):''} onChange={e=>setMatch(l.lineId,e.target.value)}><option value="">Leave unmatched</option>{bookRows.filter(j=>j.eligible&&j.amountCents===l.amountCents&&Math.abs(Date.parse(j.accountingDate+'T00:00:00Z')-Date.parse(l.postedDate+'T00:00:00Z'))<=windowDays*86400000).map(j=><option key={keyFor(j)} value={keyFor(j)} disabled={used.has(keyFor(j))}>{candidateKeys.has(keyFor(j))?'Suggested · ':''}{j.accountingDate} · {money(j.amountCents)} · {j.ledger} · {j.reference??j.journalId}</option>)}</select></label></div>;})}{!lines.length&&<p>No statement lines.</p>}</section>}
     <label className="crm-check"><input type="checkbox" aria-label="Acknowledge bank comparison exceptions" checked={value.acknowledgeExceptions} onChange={e=>set('acknowledgeExceptions',e.target.checked)}/>I acknowledge all remaining differences, unmatched lines and disclosed exceptions in this preparation.</label>
    </>}
    <label>Notes<textarea aria-label="Bank preparation notes" maxLength={4000} value={value.notes} onChange={e=>set('notes',e.target.value)}/></label>
   </fieldset>
   <EvidencePicker {...{api,data,blocked,onFailure}} csvOnly={tab==='import'} refs={value.documents} onChange={documents=>setValue(s=>({...s,documents,...(tab==='import'?{sourceDocument:documents[0]??null}:{})}))}/>
   <div className="protected-actions"><button className="button primary" disabled={blocked||!canSave} type="submit">Prepare frozen bank basis</button><button className="button secondary" disabled={blocked} type="button" onClick={onCancel}>Cancel</button></div>
  </form>
 </section>;
}
function CentsInput({label,title,value,onChange}){return <label>{title}<input aria-label={label} inputMode="text" pattern="-?(0|[1-9][0-9]*)" required value={value} onChange={e=>onChange(e.target.value)}/></label>;}
function EvidencePicker({api,data,blocked,onFailure,csvOnly,refs,onChange}){
 const [job,setJob]=useState(refs[0]?.jobId??''),[files,setFiles]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let live=true;setFiles([]);setError('');setLoading(true);void(async()=>{try{const docs=job?await api.documents(job):[],all=await Promise.all(docs.map(async d=>(await api.versions(job,d.id)).map(v=>({...v,documentId:d.id,current:v.number===d.revision}))));if(live)setFiles(all.flat());}catch(e){if(live){setError(e.message);if(e.status!==403)onFailure(e);}}finally{if(live)setLoading(false);}})();return()=>{live=false;};},[job,api]);
 return <fieldset disabled={blocked}><legend>{csvOnly?'Private CSV source evidence':'Private review evidence'}</legend>{error&&<Notice error>{error}</Notice>}<label>Evidence job<select aria-label="Bank evidence job" value={job} onChange={e=>{setJob(e.target.value);onChange([]);}}><option value="">Select job</option>{data.jobs.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}</select></label>{job&&<label>Exact current document version<select aria-label="Bank evidence version" required disabled={loading} value={refs[0]?.versionId??''} onChange={e=>{const v=files.find(f=>f.id===e.target.value);onChange(v?[{jobId:job,documentId:v.documentId,versionId:v.id}]:[]);}}><option value="">{loading?'Loading private documents…':'Select evidence version'}</option>{files.filter(f=>f.current&&(!csvOnly||f.mediaType==='text/csv')).map(f=><option key={f.id} value={f.id}>{f.filename} · v{f.number} · {f.scanState}</option>)}</select></label>}<small>Evidence must pass the configured private document scanner before review. Quarantined files cannot be accepted.</small></fieldset>;
}
