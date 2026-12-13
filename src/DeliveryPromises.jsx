import React,{useCallback,useEffect,useRef,useState} from 'react';

export default function DeliveryPromises({api,ctx,issue,onFailure}){
 const [records,setRecords]=useState([]),[history,setHistory]=useState([]),[editing,setEditing]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [saving,setSaving]=useState(false),[uncertain,setUncertain]=useState(false);
 const pending=useRef(null),sequence=useRef(0),lines=issue.payload.document.lines;
 const empty=()=>({shipmentRef:'',lineKey:lines[0]?.key??'',quantity:'',windowStart:'',windowEnd:'',confirmationSource:''});
 const [form,setForm]=useState(empty);
 const load=useCallback(async()=>{
   const request=++sequence.current;setLoading(true);setError('');
   try{const result=await api.deliveryPromises(issue.id);if(request===sequence.current){setRecords(result.records);setHistory(result.history??[]);}}
   catch(e){if(request===sequence.current){setError(e.message);onFailure(e);}}
   finally{if(request===sequence.current)setLoading(false);}
 },[api,issue.id,onFailure]);
 useEffect(()=>{void load();return()=>{sequence.current++;};},[load]);
 async function save(event){
   event.preventDefault();if(saving)return;
   if(!pending.current)pending.current={payload:{...form,purchaseRevision:issue.purchaseRevision,...(editing?{promiseId:editing.id,expectedRevision:editing.revision}:{})},key:crypto.randomUUID()};
   const request=pending.current;setSaving(true);setError('');
   try{await api.recordDeliveryPromise(issue.id,request.payload,request.key);pending.current=null;setUncertain(false);setEditing(null);setForm(empty());await load();}
   catch(e){if(e.status&&e.status<500){pending.current=null;setUncertain(false);}else setUncertain(true);setError(e.message);onFailure(e);}
   finally{setSaving(false);}
 }
 function revise(row){
   setEditing(row);setError('');setForm({shipmentRef:row.shipmentRef,lineKey:row.lineKey,quantity:row.promisedQuantity,windowStart:row.windowStart,windowEnd:row.windowEnd,confirmationSource:''});
 }
 const change=key=>({value:form[key],onChange:e=>setForm({...form,[key]:e.target.value})});
 return <section aria-label="Supplier delivery windows"><h4>Supplier delivery windows</h4>
 {error&&<p role="alert">{error}</p>}
 {loading?<p>Loading delivery windows…</p>:<>{records.length===0?<p>No confirmed delivery windows recorded.</p>:<ul>{records.map(r=><li key={r.id}><strong>{r.shipmentRef}</strong> · {lines.find(l=>l.key===r.lineKey)?.label} · {r.promisedQuantity} {lines.find(l=>l.key===r.lineKey)?.unit}<p>{r.windowStart} through {r.windowEnd} · {r.confirmationSource}</p>{ctx.grants.includes('purchasing:write')&&<button type="button" className="text-button" disabled={saving||uncertain} onClick={()=>revise(r)}>Revise delivery window</button>}
 {r.revision>1&&<details><summary>Delivery promise history</summary><ol>{history.filter(v=>v.id===r.id).sort((a,b)=>a.revision-b.revision).map(v=><li key={v.revision}>Revision {v.revision} · {v.windowStart} through {v.windowEnd} · {v.confirmationSource} · {v.actorId} · {v.recordedAt}</li>)}</ol></details>}</li>)}</ul>}
 {ctx.grants.includes('purchasing:write')&&<form onSubmit={save}><fieldset disabled={saving||uncertain}>
 <label>Shipment reference<input required maxLength={120} readOnly={!!editing} {...change('shipmentRef')}/></label>
 <label>Issued material<select disabled={!!editing} {...change('lineKey')}>{lines.map(l=><option key={l.key} value={l.key}>{l.label} · {l.quantity} {l.unit}</option>)}</select></label>
 <label>Promised quantity<input required inputMode="decimal" readOnly={!!editing} {...change('quantity')}/></label>
 <label>Delivery from<input required type="date" {...change('windowStart')}/></label>
 <label>Delivery through<input required type="date" min={form.windowStart} {...change('windowEnd')}/></label>
 <label>Confirmation source<input required maxLength={500} {...change('confirmationSource')}/></label>
 </fieldset><button className="button secondary" disabled={saving}>{uncertain?'Retry original delivery window':editing?'Save revised window':'Save delivery window'}</button>{editing&&<button type="button" className="text-button" disabled={saving||uncertain} onClick={()=>{setEditing(null);setForm(empty());}}>Cancel revision</button>}</form>}</>}
 <button type="button" className="text-button" disabled={loading||saving||uncertain} onClick={load}>Refresh delivery windows</button></section>;
}
