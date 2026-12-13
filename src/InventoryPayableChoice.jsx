import React,{useEffect,useState} from 'react';
import {handoffReportHash} from './lib/retained-report-hash.mjs';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';

export default function InventoryPayableChoice({api,onFailure,branch,field,onChange,value}){
  const kind=field.type==='payable-credit'?'credit':'bill',path='/v1/payables?kind='+kind;
  const [selected,setSelected]=useState(''),[record,setRecord]=useState(null),[error,setError]=useState('');
  const page=useInventoryPage(api,path,r=>{
    if(!Array.isArray(r.records))throw Error('The supplier documents could not be loaded.');
    return {items:r.records.filter(d=>d.state==='accepted'&&d.packet?.source?.effective?.snapshot?.branchId===branch),next:r.nextCursor};
  },onFailure);
  useEffect(()=>{
    if(!selected){setRecord(null);return;}
    const c=new AbortController();setRecord(null);setError('');
    (async()=>{
      const r=await api.request('/v1/payables/'+selected,{signal:c.signal}),snapshot=r.effectiveRecord;
      if(!snapshot||snapshot.id!==selected||snapshot.kind!==kind||r.state!=='accepted'||snapshot.packet?.source?.effective?.snapshot?.branchId!==branch)
        throw Error('Select a current accepted supplier document in this branch.');
      const digest=await handoffReportHash(snapshot);
      if(!c.signal.aborted)setRecord({snapshot,digest});
    })().catch(e=>{if(!c.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>c.abort();
  },[api,selected,branch,kind]);
  const lines=record?.snapshot.packet.calculation.lines??[];
  return <div><label>{field.label} document<select required aria-label={field.label+' document'} value={selected} onChange={e=>{setSelected(e.target.value);onChange({[field.key]:null});}}>
    <option value="">Select an accepted {kind}</option>{page.items.map(d=><option key={d.id} value={d.id}>{d.packet.calculation.reference} · {d.data.title} · {showCents(d.packet.calculation.totalCents)}</option>)}
    </select></label><PageControls page={page} label={'Load more supplier '+(kind==='credit'?'credits':'bills')}/>
    {error&&<p role="alert">{error}</p>}{record&&<label>{field.label}<select aria-label={field.label} required value={value?JSON.stringify([value.allocationId,value.lineKey]):''} onChange={e=>{
      const line=lines.find(l=>JSON.stringify([l.allocationId,l.key])===e.target.value);
      onChange({[field.key]:line?{recordId:selected,revision:record.snapshot.revision,sha256:record.digest,allocationId:line.allocationId,lineKey:line.key}:null});
    }}><option value="">Select a document line</option>{lines.map(l=><option key={JSON.stringify([l.allocationId,l.key])} value={JSON.stringify([l.allocationId,l.key])}>{l.key} · {l.costCode} · {l.quantity} {l.unit} · {showCents(l.amountCents)}</option>)}</select></label>}</div>;
}
