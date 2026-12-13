import React,{useCallback,useState} from 'react';
import SectionSourceEntry from './SectionSourceEntry.jsx';
import {ReportPages,ReportSize,useRoofReport} from './RoofReportControls.jsx';
import {dueLabels,obligationKinds,verifyObligations} from './lib/roof-section-reports.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';

export default function MaintenanceVisits({api,ctx,onFailure,onBack}){
  const [asOf,setAsOf]=useState(()=>submissionCalendarDate(Date.now(),'America/Chicago'));
  const [kind,setKind]=useState('all'),[due,setDue]=useState('all'),[limit,setLimit]=useState(25);
  const [cursors,setCursors]=useState([null]),[source,setSource]=useState(null);
  const cursor=cursors.at(-1),params=new URLSearchParams({asOf,kind,due,limit:String(limit)});
  if(cursor)params.set('cursor',cursor);
  const verify=useCallback(page=>verifyObligations(page,ctx,{asOf,kind,due},limit,cursor),[ctx,asOf,kind,due,limit,cursor]);
  const {page,error,refresh}=useRoofReport(api,ctx,asOf&&!source?'/v1/roof-maintenance-obligations?'+params:null,verify,onFailure);
  function change(setter,value){setCursors([null]);setter(value);}
  return <section className="card padded" aria-label="Maintenance visits">
    <div className="section-head"><h2>Maintenance visits</h2><button type="button" className="text-button" onClick={onBack}>Back to jobs</button></div>
    {source?<SectionSourceEntry {...{api,ctx,onFailure}} viewJobId={source.viewJobId} branchId={source.branchId} propertyId={source.propertyId}
      sectionId={source.sectionId} sourceEventId={source.sourceEventId} sourceJobId={source.sourceJobId} sourceJobNumber={source.sourceJobNumber}
      sourceSha256={source.sourceSha256} backLabel="Back to maintenance visits" onBack={()=>setSource(null)}/>:<>
      <p>Review outstanding work across your branches. The comparison date shows which visits and follow-ups are overdue.</p>
      <div className="protected-actions">
        <label>Compare due dates to<input required type="date" value={asOf} onChange={e=>change(setAsOf,e.target.value)}/></label>
        <label>Obligation type<select aria-label="Obligation type" value={kind} onChange={e=>change(setKind,e.target.value)}>
          <option value="all">All obligations</option>{Object.entries(obligationKinds).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
        <label>Due status<select aria-label="Due status" value={due} onChange={e=>change(setDue,e.target.value)}>
          <option value="all">All due dates</option>{Object.entries(dueLabels).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
        <ReportSize label="Obligations per page" value={limit} onChange={n=>change(setLimit,n)}/>
        <button className="button secondary" type="button" onClick={refresh}>Refresh maintenance visits</button>
      </div>
      {!asOf?<p>Choose a comparison date.</p>:error?<p role="alert">{error}</p>:!page?<p role="status">Loading maintenance visits…</p>:
        page.items.length?<div className="protected-records">{page.items.map(row=><article key={row.obligationId}>
          <div><strong>{row.sectionName}</strong><p>{obligationKinds[row.kind]} · {row.summary}</p>
            <p>{dueLabels[row.dueStatus]} · {row.dueOn}{row.originalDueOn!==row.dueOn?' · Originally due '+row.originalDueOn:''}</p>
            <p>Job {row.sourceJobNumber}{row.viewJobArchived?' · Archived property job':''}{row.owner?' · '+row.owner:''}</p>
          </div><button type="button" className="button secondary" onClick={()=>setSource(row)}>Open source entry</button>
        </article>)}</div>:<p>No outstanding maintenance matches these filters.</p>}
      <ReportPages name="maintenance" {...{cursors,setCursors}} next={page?.nextCursor}/>
    </>}
  </section>;
}
