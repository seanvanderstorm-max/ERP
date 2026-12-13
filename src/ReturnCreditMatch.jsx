import React,{useEffect,useRef,useState} from 'react';
export default function ReturnCreditMatch({api,record,onFailure,allowMatch}){
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 const base='/v1/delivery-resolution/'+encodeURIComponent(record.id)+'/return-credits';
 async function load(next=false){
   const request=++seq.current;setBusy(true);setError('');
   try{const page=await api.request(base+(next?'?cursor='+encodeURIComponent(data.nextCursor):''));
     if(request===seq.current)setData({...page,records:next?[...data.records,...page.records]:page.records});
   }catch(e){if(request===seq.current){setError(e.message);setData(null);onFailure(e);}}
   finally{if(request===seq.current)setBusy(false);}
 }
 async function match(credit){
   if(busy)return;setBusy(true);setError('');
   try{await api.mutate(base,{payload:{caseVersionId:data.caseVersionId,creditId:credit.id,creditVersionId:credit.versionId}});await load();}
   catch(e){setBusy(false);setError(e.message);onFailure(e);}
 }
 return <section className="card padded" aria-label="Return credit matching"><h3>Supplier credit for this return</h3>
 <button className="button secondary" disabled={busy} onClick={()=>load()}>Find matching vendor credits</button>
 {error&&<p role="alert">{error}</p>}{data&&<>{data.links.map(l=><p key={l.creditId}>Matched credit {l.reference} · {l.recordedAt}</p>)}
 {!data.records.length&&<p>No accepted credits match this supplier, job and purchase order.</p>}
 {data.records.map(c=><article key={c.id}><strong>{c.reference} · {c.title}</strong> {c.used?'Credit already matched':allowMatch&&<button className="button secondary" disabled={busy} onClick={()=>match(c)}>Match this credit</button>}</article>)}
 {data.nextCursor&&<button className="text-button" disabled={busy} onClick={()=>load(true)}>More credits</button>}</>}</section>;
}
