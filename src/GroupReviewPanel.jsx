import React,{useState} from 'react';
import {GroupValue,human} from './GroupReportingFields.jsx';

export function GroupReviewPanel({detail,action,title,children}){
  const [selected,select]=useState('');
  const editions=detail.history.filter(e=>e.action===action).slice().reverse();
  if(!editions.length)return null;
  const e=editions.find(x=>x.sha256===selected)??editions[0];
  return <section aria-label={title}><h3>{title}</h3>
    <label>{title+' edition'}<select value={e.sha256} onChange={ev=>select(ev.target.value)}>
      {editions.map(rec=><option key={rec.sha256} value={rec.sha256}>Edition {rec.revision} · {rec.createdAt?.slice(0,10)}</option>)}</select></label>
    <div key={e.sha256}>{children(e)}</div>
    <details><summary>Review basis</summary><p>{e.data.reason}</p><dl className="group-facts"><dt>Edition fingerprint</dt><dd>{e.sha256}</dd></dl></details></section>;
}
export function ResultFacts({result}){
  return <dl className="group-facts">{Object.entries(result).filter(([key])=>key!=='set').map(([key,val])=>
    <React.Fragment key={key}><dt>{human(key).replace(/ cents$/i,'')}</dt><dd><GroupValue name={key} value={val}/></dd></React.Fragment>)}</dl>;
}
export function ReadinessReport({detail}){
  return <GroupReviewPanel detail={detail} action="check_completeness" title="Reporting completeness">{e=>{
    const r=e.result;
    return <><p>{r.receivedCount} of {r.expectedCount} balance packages received · {r.ready?'Ready to aggregate':r.issues.length+' items to resolve'}</p>
      {r.issues.length>0&&<ul>{r.issues.map((issue,i)=><li key={i}>{issue.detail} {issue.entityId&&<small>{issue.entityId}</small>}</li>)}</ul>}
      <details><summary>Source editions checked</summary><GroupValue name="source editions" value={r.sourceEditions}/></details></>;
  }}</GroupReviewPanel>;
}
