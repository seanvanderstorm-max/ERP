import React,{useEffect,useRef,useState} from 'react';
import {Users,Building2,HardHat,ArrowUpRight,ShieldCheck,CalendarClock,RefreshCw} from 'lucide-react';
import {availableOverviewWorkspaces,overviewHealth,localCalendarDay,delayUntilNextLocalDay} from './lib/workspace-overview.mjs';

const scopeKey=ctx=>JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,[...ctx.branchIds].sort(),[...ctx.grants].sort()]);

function LeadFollowups({ctx,api,onOpenLead,onFailure}){
 const [refresh,setRefresh]=useState(0),[state,setState]=useState({status:'loading'}),observedDay=useRef(localCalendarDay());
 useEffect(()=>{let timer;const check=()=>{const now=new Date(),day=localCalendarDay(now);if(day!==observedDay.current){observedDay.current=day;setState({status:'loading'});setRefresh(n=>n+1);}clearTimeout(timer);timer=setTimeout(check,delayUntilNextLocalDay(now));};
  const visible=()=>{if(!document.hidden)check();};check();window.addEventListener('focus',check);document.addEventListener('visibilitychange',visible);
  return()=>{clearTimeout(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',visible);};
 },[]);
 useEffect(()=>{const controller=new AbortController(),asOf=localCalendarDay();let active=true;observedDay.current=asOf;setState({status:'loading'});
  api.leadFollowups(asOf,ctx,{signal:controller.signal}).then(data=>{if(active)setState({status:'ready',data});}).catch(error=>{if(active&&!controller.signal.aborted){setState({status:'error'});if(error.status===401||error.status===403)onFailure(error);}});
  return()=>{active=false;controller.abort();};
 },[api,ctx,onFailure,refresh]);
 return <section className="card padded overview-followups" aria-labelledby="overview-followups-title">
  <div className="overview-followups-header"><div><h2 id="overview-followups-title"><CalendarClock size={19} aria-hidden="true"/> Lead follow-ups</h2><p>Open leads that need attention, using this device’s local date.</p></div><button className="button secondary" onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={14} aria-hidden="true"/>Refresh follow-ups</button></div>
  {state.status==='loading'?<p role="status">Loading lead follow-ups…</p>:state.status==='error'?<div role="alert"><p>Unable to load lead follow-ups.</p><button className="button secondary" onClick={()=>setRefresh(n=>n+1)}>Retry follow-ups</button></div>:<>
   <p>Using this device’s local date: {state.data.asOf}</p>
   <div className="overview-followups-counts"><span><strong>{state.data.counts.overdue.toLocaleString()}</strong> Overdue</span><span><strong>{state.data.counts.dueToday.toLocaleString()}</strong> Due today</span></div>
   {state.data.records.length?<ul className="overview-followups-list">{state.data.records.map(item=><li key={item.id}><div><strong>{item.title}</strong><p>{item.nextAction}</p><small>{item.dueDate<state.data.asOf?'Overdue':'Due today'} · {item.dueDate}</small></div><button className="button secondary" aria-label={`Open lead ${item.title}`} onClick={()=>onOpenLead(item.id)}>Open lead</button></li>)}</ul>:<p>No lead follow-ups are due today.</p>}
   {state.data.hasMore&&<p>Showing the first {state.data.records.length} follow-ups. Open Leads to see the full list.</p>}
  </>}
 </section>;
}

export default function OverviewWorkspace({ctx,data,api,navigate,onOpenLead,onFailure}){
 const [health,setHealth]=useState({scanner:'unknown',pilot:'unknown'});
 useEffect(()=>{let active=true;setHealth({scanner:'unknown',pilot:'unknown'});
  api.request('/health').then(value=>{if(active)setHealth({...overviewHealth(value),release:value?.service==='roof-operational-api'&&/^P[0-9]{1,2}[A-Z]{0,3}[0-9]{0,2}$/.test(value.phase)?value.phase:null});}).catch(error=>{if(active&&error.status===401)onFailure(error);});
  return()=>{active=false;};
 },[api,onFailure,ctx]);
 const counts=[['Customers','customers',Users],['Properties','properties',Building2],['Jobs','jobs',HardHat]].filter(([,kind])=>ctx.grants.includes(kind+':read'));
 const destinations=availableOverviewWorkspaces(ctx.grants);
 return <>
  <section aria-labelledby="overview-records-title"><div className="overview-section-header"><h2 id="overview-records-title">Your records</h2><p>Loaded records available to your current access. Refresh the workspace to update these counts.</p></div>
   {counts.length?<div className="protected-stats">{counts.map(([name,kind,Icon])=><button className="card padded" key={kind} onClick={()=>navigate(name)} aria-label={`View ${name.toLowerCase()} records`}><Icon aria-hidden="true"/><strong>{data[kind].length}</strong><span>{name}</span></button>)}</div>:<p>No customer, property or job records are available with this session’s permissions.</p>}
  </section>
  {ctx.grants.includes('leads:read')&&<LeadFollowups key={scopeKey(ctx)} {...{ctx,api,onOpenLead,onFailure}}/>}
  <section className="overview-section" aria-labelledby="overview-workspaces-title"><div className="overview-section-header"><h2 id="overview-workspaces-title">Open a workspace</h2><p>Choose an area to work with the records and actions your role permits.</p></div>
   {destinations.length?<div className="overview-workspace-grid">{destinations.map(item=><button className="card padded overview-workspace-card" key={item.page} onClick={()=>navigate(item.page)} aria-label={`Open ${item.label.toLowerCase()}`}><span><strong>{item.label}</strong><small>{item.description}</small>{item.entityScope&&<small>Requires access to all active entity branches.</small>}</span><ArrowUpRight size={18} aria-hidden="true"/></button>)}</div>:<div className="card padded"><p>No additional workspaces are available for this session. Contact your administrator if access is needed.</p></div>}
  </section>
  <section className="card padded overview-readiness" aria-labelledby="overview-readiness-title"><div><ShieldCheck aria-hidden="true"/><h2 id="overview-readiness-title">Readiness</h2><p>Review the current rollout limits before relying on these workflows for company operations.</p></div>
   {health.release&&<p>Installed RoofUs release <strong>{health.release}</strong></p>}
   <div className="overview-readiness-list"><div><strong>{health.pilot==='not-ready'?'Pilot setup in progress':health.pilot==='reported-ready'?'Readiness flag reported':'Pilot readiness unavailable'}</strong><p>{health.pilot==='reported-ready'?'Confirm current acceptance and operational checks before use.':health.pilot==='not-ready'?'Company acceptance and operating controls are still needed before production use.':'Readiness could not be checked. Contact your administrator.'}</p></div>
    <div><strong>{health.scanner==='not-configured'?'Scanner not configured':health.scanner==='configured'?'Scanner configured':'Scanner status unavailable'}</strong><p>{health.scanner==='not-configured'?'New uploads are quarantined. Scanner configuration is required for future clean scans.':health.scanner==='configured'?'Documents require a clean scan. Configuration alone does not prove that scanner checks pass or that it is ready for company data.':'Documents require a clean scan. Check scanner status with your administrator.'}</p></div>
    <div><strong>Production ledger approval</strong><p>You can start cash planning and reporting directly in RoofUs. QuickBooks is optional. Using RoofUs as the official ledger still requires a controller-approved cutover.</p><a className="protected-demo-link" href="/demo">Explore the separate sample accounting demo</a></div>
   </div>
  </section>
 </>;
}
