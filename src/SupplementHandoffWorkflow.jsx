import React,{useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {nextActionNames} from './lib/supplement-handoff-workflow.mjs';
import {submissionChannels} from './lib/supplement-submission.mjs';
import {determinationNames} from './lib/carrier-determination.mjs';
import {submissionActions} from './lib/submission-status.mjs';
import {correspondenceNames} from './lib/submission-correspondence.mjs';

function HistoryDetails({label,children}){
  const [open,setOpen]=useState(false);
  return <details onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}><summary>{label}</summary>{open&&children}</details>;
}

function Submission({record:s}){
  const d=s.latestDetermination,latest=s.lifecycle.at(-1);
  return <section className="card padded" aria-label={'Submission '+s.submissionReference}>
    <h6>{s.submissionReference} · {s.status==='active'?'Active submission':'Withdrawn submission'}</h6>
    <p>{s.submittedDate} ({s.timeZone}) · {submissionChannels[s.channel]} · {s.recipient}</p>
    <p>Submission evidence · {s.sourceReference}</p>
    {latest&&<p>Latest status change · {submissionActions[latest.action].receipt} · {latest.observedDate} · {latest.sourceReference}</p>}
    <p>Submitted request · {signedDollars(s.requestedCents)}</p>
    {d?<><p>Current carrier decision · {determinationNames[d.decision]} · {signedDollars(s.approvedCents)}</p>
      <p>{d.determinationDate} · {d.sourceReference}</p></>:<p>No carrier determination recorded.</p>}
    <p><strong>Unanswered requests · {s.openRequests.length}</strong></p>
    {s.openRequests.length>0&&<ul>{s.openRequests.map(e=><li key={e.id}><strong>{e.note}</strong>
      <p>{e.sourceReference} · Received {e.observedDate} · {e.dueDate?'Due '+e.dueDate:'No due date'}</p></li>)}</ul>}
    <p>Submission next step · {nextActionNames[s.nextAction]}</p>
    {(s.lifecycle.length>0||s.correspondence.length>0||s.determinations.length>0)&&<HistoryDetails label="Submission history">
      {s.lifecycle.length>0&&<><p>Status changes</p><ol>{s.lifecycle.map(e=><li key={e.id}>{submissionActions[e.action].receipt} · {e.observedDate} · {e.sourceReference} · {e.reason}</li>)}</ol></>}
      {s.correspondence.length>0&&<><p>Carrier correspondence</p><ol>{s.correspondence.map(e=><li key={e.id}>{correspondenceNames[e.kind]} · {e.observedDate} · {e.sourceReference}{e.dueDate?' · Due '+e.dueDate:''}<p>{e.note}</p></li>)}</ol></>}
      {s.determinations.length>0&&<><p>Documented carrier decisions</p><ol>{s.determinations.map(e=><li key={e.id}>{e.id===d.id?'Current':'Replaced'} · {determinationNames[e.decision]} · {signedDollars(e.approvedCents)} · {e.determinationDate} · {e.sourceReference}</li>)}</ol></>}
    </HistoryDetails>}
  </section>;
}
function Edition({edition:e,submission}){
  return <><p>Saved {new Date(e.createdAt).toLocaleDateString()} · {e.sourceChanged?'Package source changed':'Source matches the current package'}</p>
    <p>Independent review · {e.review?e.review.decision==='approve'?'Approved':'Returned for changes':'Awaiting review'}</p>
    {submission?<Submission record={submission}/>:<p>No outside submission recorded for this edition.</p>}</>;
}
export default function SupplementHandoffWorkflow({workflow}){
  if(!workflow)return <section aria-label="Carrier submission workflow"><h5>Carrier submission workflow</h5>
    <p>No saved package edition. Prepare a package edition when ready for review.</p></section>;
  const latest=workflow.editions.at(-1),submissions=new Map(workflow.submissions.map(s=>[s.editionId,s]));
  return <section aria-label="Carrier submission workflow"><h5>Carrier submission workflow</h5>
    <p><strong>Package next step · {nextActionNames[workflow.nextAction]}</strong></p>
    <h6>Latest saved edition · {latest.revision}</h6><Edition edition={latest} submission={submissions.get(latest.id)}/>
    {workflow.editions.length>1&&<HistoryDetails label={'Earlier package editions · '+(workflow.editions.length-1)}>
      {workflow.editions.slice(0,-1).reverse().map(e=><HistoryDetails key={e.id} label={'Saved edition '+e.revision}>
        <Edition edition={e} submission={submissions.get(e.id)}/></HistoryDetails>)}</HistoryDetails>}
  </section>;
}
