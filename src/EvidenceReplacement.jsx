import React,{useState} from 'react';
export default function EvidenceReplacement({label,value,files,onChange,required=false}){
 const [filter,find]=useState(''),selected=files.find(f=>f.id===value?.versionId);
 const eligible=files.filter(f=>f.current&&f.scanState==='clean'&&(!filter||f.filename.toLowerCase().includes(filter.trim().toLowerCase())));
 return <div>{selected&&(!selected.current||selected.scanState!=='clean')&&<p>Selected edition · {selected.filename} · {selected.scanState} · {selected.current?'current':'superseded'}. Choose a current clean replacement to change this review.</p>}
 <label>Find approved evidence for {label}<input type="search" value={filter} onChange={e=>find(e.target.value)}/></label>
 <label>{label}<select aria-label={label} required={required} value={value?.versionId??''} onChange={e=>{const f=eligible.find(f=>f.id===e.target.value);onChange(f?{documentId:f.documentId,versionId:f.id}:null);}}>
 <option value="">Select private evidence</option>{value?.versionId&&!eligible.some(f=>f.id===value.versionId)&&<option disabled value={value.versionId}>{selected?.filename??'Previously selected evidence'} · retained edition</option>}
 {eligible.map(f=><option key={f.id} value={f.id}>{f.filename} · v{f.number} · clean · current</option>)}</select></label>
 {!eligible.length&&<small>No current clean evidence matches this search.</small>}</div>;
}