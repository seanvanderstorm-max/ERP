import React,{useState} from 'react';

const label=key=>({title:'Report title',fieldDate:'Work date',timeZone:'Time zone',actualCrewId:'Crew',
 actualIntervals:'Time entries',work:'Work observations',materials:'Planned materials',unplannedMaterials:'Unplanned materials',
 workSummary:'Work summary',followUp:'Follow-up',deviationExplanation:'Schedule deviations'}[key]??key);
const display=value=>typeof value==='string'?value||'(empty)':JSON.stringify(value,null,2);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export default function FieldDraftConflict({base,pending,current,onApply,onOpen}){
 const [choices,setChoices]=useState({});
 if(current.state!=='draft'||base.sourceVersionId!==current.sourceVersionId)return <div role="alert">
 <p>The saved report moved beyond this draft. Your unsaved wording is still visible below.</p>
 <button type="button" className="button secondary" onClick={onOpen}>Open current field record</button></div>;
 const keys=Object.keys(current.data),both=keys.filter(k=>!same(pending[k],base.data[k])&&!same(current.data[k],base.data[k])&&!same(current.data[k],pending[k]));
 function apply(){
   const merged={...current.data};
   for(const k of keys){if(!same(pending[k],base.data[k])&&(!both.includes(k)||choices[k]==='mine'))merged[k]=pending[k];}
   onApply(merged);
 }
 return <section className="card padded" aria-label="Field draft conflict"><h3>Review conflicting field edits</h3>
 <p>A teammate saved revision {current.revision}. Choose wording for fields you both changed. Other edits will be combined.</p>
 {both.map(k=><fieldset key={k}><legend>{label(k)}</legend>{[['saved','Saved by teammate',current.data[k]],['mine','My unsaved entry',pending[k]]].map(([option,title,value])=><label key={option}>
 <input type="radio" name={'field-conflict-'+k} checked={choices[k]===option} onChange={()=>setChoices({...choices,[k]:option})}/>{title}<pre>{display(value)}</pre></label>)}</fieldset>)}
 <button type="button" className="button secondary" disabled={both.some(k=>!choices[k])} onClick={apply}>Use reviewed changes in draft</button></section>;
}
