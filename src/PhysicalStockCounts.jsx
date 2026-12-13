import React,{useEffect,useState} from 'react';
import {Plus} from 'lucide-react';
import StockCountVariance from './StockCountVariance.jsx';
import StockRecountQueue from './StockRecountQueue.jsx';
import InventoryOperations from './InventoryOperations.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {checkedCount,checkedCountPage,countBuckets,countInput,countPath,countQuantities,countStatuses} from './lib/physical-stock-counts.mjs';
import './physical-stock-counts.css';

function Alert({children}){return children?<p className="stock-error" role="alert">{children}</p>:null;}
function Totals({values,unit,label}){
  return <dl className="stock-totals" aria-label={label}>{Object.entries({physical:'Physically counted',companyOwned:'Company-owned',usable:'Company usable'}).map(([key,name])=>
    <div key={key}><dt>{name}</dt><dd>{values[key]} <small>{unit}</small></dd></div>)}</dl>;
}
function Edition({e}){
  const d=e.data;
  return <div className="stock-edition"><h4>{d.itemName} · Edition {e.revision}</h4>
    <p>{countStatuses[e.status]} · Counted {d.countDate} · {d.location}{d.bin?' / '+d.bin:''}</p>
    <Totals values={e.quantities} unit={d.unit} label="Edition quantities"/>
    <dl className="stock-evidence">{Object.entries(countBuckets).map(([k,name])=><React.Fragment key={k}><dt>{name}</dt><dd>{d[k]} {d.unit}</dd></React.Fragment>)}
      <dt>Count sheet reference</dt><dd>{d.sourceReference}</dd><dt>Ownership basis</dt><dd>{d.ownershipBasis}</dd>
      {e.reason&&<><dt>{e.action==='review_count'?'Review note':'Reason for new edition'}</dt><dd>{e.reason}</dd></>}
      <dt>Recorded by</dt><dd>{e.actor}</dd><dt>Recorded at</dt><dd>{new Date(e.createdAt).toLocaleString()}</dd><dt>Edition checksum</dt><dd><code>{e.sha256}</code></dd></dl>
  </div>;
}
const textFields=[['itemCode','Item code',64],['itemName','Item name',160],['unit','Unit',40],['location','Location',120],['bin','Bin (optional)',80]];
function CountEntry({api,ctx,onFailure,branch,cutoff,previous,onSaved,onConflict,onClose}){
  const path=countPath(branch)+(previous?'/'+previous.stockId:'');
  const op=useAmendmentAction({api,ctx,onFailure,path});
  const [form,setForm]=useState(()=>previous?{...previous.data,countDate:cutoff,sourceReference:'',reason:''}:
    {itemCode:'',itemName:'',unit:'',location:'',bin:'',countDate:cutoff,sourceReference:'',ownershipBasis:'',usable:'',damaged:'',quarantined:'',thirdParty:'',reason:''});
  const set=(key,value)=>setForm(f=>({...f,[key]:value}));
  function submit(e){
    e.preventDefault();
    op.commit(()=>({action:'record_count',expectedRevision:previous?.revision??0,expectedSha256:previous?.sha256??null,
      data:countInput(form),reason:previous?form.reason.trim():null}),
    (r,cmd)=>r?.event?.action===cmd.action&&r.event.branchId===branch&&r.event.status==='pending'&&r.event.previousSha256===cmd.expectedSha256&&
      r.event.revision===cmd.expectedRevision+1,
    async(r,signal)=>{await checkedCount(r.event,branch,previous?.stockId);await onSaved(r.event,signal);},onConflict);
  }
  let preview=null;try{preview=countQuantities(form);}catch{/* A partial entry has no count total. */}
  return <form className="stock-entry" onSubmit={submit} aria-label="Physical count entry"><h3>{previous?'New count edition':'New physical count'}</h3>
    <fieldset disabled={op.locked}><legend>Item and location</legend><div className="stock-fields">
      {textFields.map(([key,name,max])=><label key={key}>{name}<input value={form[key]??''} maxLength={max} required={key!=='bin'} readOnly={!!previous&&key!=='itemName'} onChange={e=>set(key,e.target.value)}/></label>)}
      <label>Count date<input type="date" required max={promiseDay()} value={form.countDate} onChange={e=>set('countDate',e.target.value)}/></label></div></fieldset>
    <fieldset disabled={op.locked}><legend>Observed quantities</legend><p>Enter each unit once. Include stock held for others under third-party stock, regardless of its condition. Enter zero where none was counted.</p>
      <div className="stock-fields">{Object.entries(countBuckets).map(([k,label])=><label key={k}>{label}<input required inputMode="decimal" autoComplete="off" value={form[k]} onChange={e=>set(k,e.target.value)}/></label>)}</div>
      {preview&&<Totals label="Proposed count totals" values={preview} unit={form.unit}/>}</fieldset>
    <fieldset disabled={op.locked}><legend>Count evidence</legend><div className="stock-fields">
      <label>Count sheet reference<input required maxLength={240} value={form.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
      <label>Ownership basis<input required maxLength={500} value={form.ownershipBasis} onChange={e=>set('ownershipBasis',e.target.value)}/></label>
      {previous&&<label>Reason for new edition<input required maxLength={500} value={form.reason} onChange={e=>set('reason',e.target.value)}/></label>}</div></fieldset>
    <Alert>{op.error}</Alert><div className="protected-actions"><button className="button primary" disabled={op.busy}>{op.uncertain?'Retry same count':'Submit count for review'}</button>
      <button type="button" className="button secondary" disabled={op.locked} onClick={onClose}>Cancel</button></div></form>;
}
function Review({api,ctx,branch,latest,onFailure,onSaved,onConflict}){
  const [note,setNote]=useState(''),[decision,setDecision]=useState(null);
  const op=useAmendmentAction({api,ctx,onFailure,path:countPath(branch)+'/'+latest.stockId});
  function act(value){
    setDecision(value);
    op.commit(()=>{if(!note.trim())throw Error('Enter a review note.');return {action:'review_count',expectedRevision:latest.revision,
      expectedSha256:latest.sha256,decision:value,reason:note.trim()};},(r,cmd)=>r?.event?.previousSha256===latest.sha256&&r.event.stockId===latest.stockId&&
      r.event.revision===latest.revision+1&&r.event.status===(cmd.decision==='accept'?'accepted':'returned'),async(r,s)=>{await checkedCount(r.event,branch,latest.stockId);await onSaved(r.event,s);},onConflict);
  }
  return <div className="stock-review"><label>Review note<textarea rows="2" maxLength={500} value={note} disabled={op.locked} onChange={e=>setNote(e.target.value)}/></label>
    <Alert>{op.error}</Alert><div className="protected-actions"><button type="button" className="button primary" disabled={op.busy||op.uncertain&&decision!=='accept'} onClick={()=>act('accept')}>Accept count</button>
      <button type="button" className="button secondary" disabled={op.busy||op.uncertain&&decision!=='return'} onClick={()=>act('return')}>Return count</button></div></div>;
}
async function readDetail(api,branch,id,cutoff,before,signal){
  const q=new URLSearchParams({cutoff});if(before)q.set('beforeRevision',before);
  const v=await api.request(countPath(branch)+'/'+id+'?'+q,{signal});
  if(v.cutoff!==cutoff||!Array.isArray(v.items)||typeof v.canReview!=='boolean'||typeof v.canRecord!=='boolean'||v.financialEffect!=='none')throw Error('Stock count history could not be verified.');
  if(v.accepted!==null){await checkedCount(v.accepted,branch,id);if(v.accepted.status!=='accepted'||v.accepted.data.countDate>cutoff)throw Error('The accepted count falls outside the selected cutoff.');}
  await checkedCount(v.latest,branch,id);await Promise.all(v.items.map(e=>checkedCount(e,branch,id)));
  return v;
}
function Register({api,ctx,onFailure,branch,cutoff}){
  const path=countPath(branch),op=useAmendmentAction({api,ctx,onFailure,path});
  const [page,setPage]=useState(null),[rows,setRows]=useState([]),[detail,setDetail]=useState(null),[edition,setEdition]=useState(null),
    [editing,setEditing]=useState(false),[initialError,setInitialError]=useState(''),[notice,setNotice]=useState('');
  async function load(signal,after=null){
    const query=new URLSearchParams({cutoff,limit:'50'});if(after)query.set('afterId',after);
    const v=await checkedCountPage(await api.request(path+'?'+query,{signal}),branch,cutoff);
    if(!signal.aborted){setPage(v);setRows(old=>after?[...old,...v.items]:v.items);setInitialError('');}
  }
  useEffect(()=>{const c=new AbortController();load(c.signal).catch(e=>{if(!c.signal.aborted){setInitialError(e.message);if(e.status===401||e.status===403)onFailure(e);}});return ()=>c.abort();},[api,branch,cutoff]);
  async function open(id,signal){
    const v=await readDetail(api,branch,id,cutoff,null,signal);if(!signal.aborted){setDetail(v);setEdition(null);setEditing(false);}
  }
  async function saved(e,s){
    await load(s);await open(e.stockId,s);
    if(!s.aborted)setNotice('Edition '+e.revision+' saved. '+countStatuses[e.status]+'.');
  }
  async function conflict(s){
    if(detail)await open(detail.latest.stockId,s);await load(s);if(!s.aborted)setNotice('The register has been refreshed. Open the current count before making another change.');
  }
  const props={api,ctx,onFailure,branch,cutoff,onSaved:saved,onConflict:conflict};
  return <><div className="section-head"><h2>Count register</h2><div className="protected-actions">
    <button type="button" className="button secondary" disabled={op.busy} onClick={()=>op.run(async s=>{await load(s);if(detail)await open(detail.latest.stockId,s);})}>Refresh counts</button>
    {page?.canRecord&&<button type="button" className="button primary" disabled={op.busy} onClick={()=>{setDetail(null);setEdition(null);setEditing(true);setNotice('');}}><Plus size={15}/>New stock count</button>}</div></div>
    <StockRecountQueue {...{api,ctx,onFailure,branch,cutoff}}/>
    <InventoryOperations {...{api,ctx,onFailure,branch}}/>
    <Alert>{op.error||initialError}</Alert>{notice&&<p role="status">{notice}</p>}
    {!page&&!initialError&&<p role="status">Loading stock counts…</p>}
    {page&&<div className="stock-register-scroll"><table aria-label="Stock count register" className="stock-register"><thead><tr>
      {['Item','Location / bin','Unit','Physically counted','Company-owned','Company usable','Count status',''].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map(({stockId,latest,accepted})=><tr key={stockId}><th scope="row">{latest.data.itemCode}<small>{latest.data.itemName}</small></th>
        <td>{latest.data.location}{latest.data.bin&&<small>{latest.data.bin}</small>}</td><td>{latest.data.unit}</td>
        {['physical','companyOwned','usable'].map(k=><td key={k} className="stock-number">{accepted?.quantities[k]??'—'}</td>)}
        <td>{countStatuses[latest.status]}<small>{accepted?'Accepted count '+accepted.data.countDate:'Awaiting accepted count'}</small></td>
        <td><button type="button" className="text-button" disabled={op.busy} onClick={()=>op.run(s=>open(stockId,s))}>Open count</button></td></tr>)}</tbody></table>
      {!rows.length&&<p>No stock counts for this branch through {cutoff}.</p>}</div>}
    {page?.nextAfterId&&<button type="button" className="text-button" disabled={op.busy} onClick={()=>op.run(s=>load(s,page.nextAfterId))}>Load more stock counts</button>}
    {!detail&&editing&&<CountEntry {...props} onClose={()=>setEditing(false)}/>}
    {detail&&<section className="stock-detail" aria-label="Stock count detail"><div className="section-head"><h3>{detail.latest.data.itemCode} · {detail.latest.data.itemName}</h3>
      <button type="button" className="text-button" onClick={()=>{setDetail(null);setEditing(false);}}>Close detail</button></div>
      {detail.accepted&&<><p>Accepted count as of {cutoff} · Counted {detail.accepted.data.countDate}</p><Totals label="Accepted count totals" values={detail.accepted.quantities} unit={detail.accepted.data.unit}/></>}
      <p>Latest edition · {countStatuses[detail.latest.status]}</p><Edition e={detail.latest}/>
      {detail.canReview&&<Review key={detail.latest.sha256} {...props} latest={detail.latest}/>}
      {detail.latest.status==='pending'&&!detail.canReview&&<p>Awaiting an independent count reviewer.</p>}
      {detail.canRecord&&!editing&&<button type="button" className="button primary" onClick={()=>setEditing(true)}>Record new edition</button>}
      {detail.canRecord&&editing&&<CountEntry key={detail.latest.sha256} {...props} previous={detail.latest} onClose={()=>setEditing(false)}/>}
      <StockCountVariance key={detail.latest.stockId} {...{api,ctx,onFailure,detail,cutoff}}/>
      <h4>Edition history</h4><ul className="stock-history">{detail.items.map(e=><li key={e.id}><span>{e.data.countDate} · {countStatuses[e.status]}</span>
        <button type="button" className="text-button" disabled={op.busy} onClick={()=>op.run(async s=>{
          const {event}=await api.request(path+'/'+e.stockId+'/revisions/'+e.revision,{signal:s});await checkedCount(event,branch,e.stockId);
          if(event.sha256!==e.sha256)throw Error('The requested stock count edition has changed.');if(!s.aborted)setEdition(event);
        })}>Open edition {e.revision}</button></li>)}</ul>
      {detail.nextBeforeRevision&&<button type="button" className="text-button" disabled={op.busy} onClick={()=>op.run(async s=>{
        const v=await readDetail(api,branch,detail.latest.stockId,cutoff,detail.nextBeforeRevision,s);
        if(v.latest.sha256!==detail.latest.sha256){await open(detail.latest.stockId,s);return;}
        if(!s.aborted)setDetail({...v,items:[...detail.items,...v.items]});
      })}>Load older editions</button>}
      {edition&&<section aria-label="Historical stock count edition"><Edition e={edition}/></section>}</section>}</>;
}
export default function PhysicalStockCounts({api,ctx,scope,onFailure}){
  const [branch,setBranch]=useState(ctx.branchIds[0]??''),[cutoff,setCutoff]=useState(promiseDay);
  return <section className="card padded physical-stock-counts"><div className="stock-filters">
    <label>Stock count branch<select value={branch} onChange={e=>setBranch(e.target.value)}>{ctx.branchIds.map(id=>
      <option key={id} value={id}>{scope?.branches?.find(b=>b.id===id)?.name??id}</option>)}</select></label>
    <label>Stock count cutoff<input type="date" max={promiseDay()} value={cutoff} onChange={e=>setCutoff(e.target.value)}/></label></div>
    {branch&&cutoff&&cutoff<=promiseDay()?<Register key={branch+cutoff} {...{api,ctx,branch,cutoff,onFailure}}/>:<p>Choose an assigned branch and a cutoff through today.</p>}</section>;
}
