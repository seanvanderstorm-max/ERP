import React,{useEffect,useState} from 'react';
import {checkedCount,countBuckets,countDifference} from './lib/physical-stock-counts.mjs';
import {uid} from './lib/collection-applications.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const buckets={physical:'Physically counted',companyOwned:'Company-owned',...countBuckets};
function criterionFrom(unit,bucket,threshold){
  const normalized=unit.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
  if(!normalized||normalized.length>40||!Object.hasOwn(buckets,bucket))throw Error('Enter the counted unit and choose a quantity.');
  if(!/^(0|[1-9]\d{0,11})(\.\d{1,3})?$/.test(threshold)||!/[1-9]/.test(threshold))throw Error('Enter a positive threshold with up to three decimal places.');
  const [whole,part='']=threshold.split('.'),fraction=part.replace(/0+$/,'');
  return {unit:normalized,bucket,threshold:whole+(fraction?'.'+fraction:'')};
}
function scaled(text){
  const [whole,part='']=text.replace(/^-/,'').split('.');
  return BigInt(whole)*1000n+BigInt(part.padEnd(3,'0'));
}
async function verifyPage(data,branch,cutoff,criterion,after){
  if(data.branchId!==branch||data.cutoff!==cutoff||data.financialEffect!=='none'||!Array.isArray(data.items)||
    !Object.keys(criterion).every(k=>data.criterion?.[k]===criterion[k])||
    data.nextAfterId!==null&&(!uid(data.nextAfterId)||after&&data.nextAfterId<=after))throw Error('The recount queue does not match your search.');
  let previous=after;
  for(const row of data.items){
    if(!uid(row.stockId)||previous&&row.stockId<=previous)throw Error('The recount queue contains an out-of-order item.');
    previous=row.stockId;
    for(const entry of [row.from,row.to]){
      await checkedCount(entry,branch,row.stockId);
      if(entry.status!=='accepted'||entry.data.countDate>cutoff||criterionFrom(entry.data.unit,criterion.bucket,criterion.threshold).unit!==criterion.unit)
        throw Error('A recount candidate uses an ineligible edition.');
    }
    const delta=countDifference(row.from.data,row.to.data);
    if(row.from.data.countDate>=row.to.data.countDate||!Object.entries(delta).every(([k,v])=>row.delta?.[k]===v)||
      row.matchedDelta!==delta[criterion.bucket]||scaled(row.matchedDelta)<scaled(criterion.threshold))throw Error('A recount candidate does not meet the threshold.');
  }
  return data;
}
function Results({api,ctx,onFailure,branch,cutoff,criterion}){
  const path='/v1/branches/'+branch+'/stock-recounts/queue';
  const op=useAmendmentAction({api,ctx,onFailure,path});
  const [page,setPage]=useState(null),[rows,setRows]=useState([]),[error,setError]=useState('');
  async function read(signal,after=null){
    const q=new URLSearchParams({cutoff,...criterion,limit:'50'});if(after)q.set('afterId',after);
    const data=await verifyPage(await api.request(path+'?'+q,{signal}),branch,cutoff,criterion,after);
    if(!signal.aborted){setPage(data);setRows(list=>after?[...list,...data.items]:data.items);setError('');}
  }
  useEffect(()=>{const c=new AbortController();read(c.signal).catch(e=>{if(!c.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});return ()=>c.abort();},[api,path,cutoff,criterion]);
  return <>{(error||op.error)&&<p role="alert" className="stock-error">{error||op.error}</p>}
    {!page&&!error&&<p role="status">Finding recounts…</p>}
    {page&&<><div className="stock-register-scroll"><table className="stock-register" aria-label="Recount candidates">
      <thead><tr>{['Item','Location / bin','Earlier count','Later count','Change ('+criterion.unit+')'].map(col=><th key={col} scope="col">{col}</th>)}</tr></thead>
      <tbody>{rows.map(({stockId,from,to,matchedDelta})=><tr key={stockId}><th scope="row">{to.data.itemCode}<small>{to.data.itemName}</small></th>
        <td>{to.data.location}{to.data.bin&&<small>{to.data.bin}</small>}</td>
        {[from,to].map(e=><td key={e.id}>{e.quantities[criterion.bucket]}<small>{e.data.countDate} · Edition {e.revision}</small></td>)}<td>{matchedDelta}</td></tr>)}</tbody>
    </table></div>
    {!rows.length&&<p>{page.nextAfterId?'No matches in the stock checked so far.':'No matching counts.'}</p>}
    {page.nextAfterId&&<button className="button secondary" type="button" disabled={op.busy} onClick={()=>op.run(s=>read(s,page.nextAfterId))}>Check more stock</button>}
    </>}</>;
}
export default function StockRecountQueue(props){
  const [open,setOpen]=useState(false),[unit,setUnit]=useState(''),[bucket,setBucket]=useState('usable'),[threshold,setThreshold]=useState(''),
    [search,setSearch]=useState(null),[error,setError]=useState('');
  function find(e){
    e.preventDefault();try{const criterion=criterionFrom(unit,bucket,threshold.trim());setSearch(old=>({criterion,id:(old?.id??0)+1}));setError('');}
    catch(err){setError(err.message);}
  }
  return <><button type="button" className="button secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Recount queue</button>
    {open&&<section aria-label="Recount queue"><p>Find stock whose last two accepted count dates differ by at least the entered quantity. Increases and decreases qualify.</p>
      <form onSubmit={find} className="stock-entry"><div className="stock-fields">
        <label>Counted unit<input maxLength={40} required placeholder="bundle" value={unit} onChange={e=>setUnit(e.target.value)}/></label>
        <label>Quantity to compare<select value={bucket} onChange={e=>setBucket(e.target.value)}>{Object.entries(buckets).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>Minimum absolute change<input inputMode="decimal" required value={threshold} onChange={e=>setThreshold(e.target.value)}/></label>
      </div><button className="button secondary">Find recounts</button></form>
      {error&&<p role="alert" className="stock-error">{error}</p>}
      {search&&<Results key={search.id} {...props} criterion={search.criterion}/>}
    </section>}</>;
}
