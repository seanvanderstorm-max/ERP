import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {centsToDollars,dollarsToCents} from './lib/supplement-format.mjs';
import {displayRate,openingHold,previewRelease,readRate,retainageAmounts,signedDollars,validRecordedRelease,validRecordedRetainage} from './lib/progress-retainage.mjs';
import RetainageAgingReport from './RetainageAgingReport.jsx';
import CommercialProgressReconciliation from './CommercialProgressReconciliation.jsx';

const cents=value=>typeof value==='string'&&/^(0|[1-9]\d{0,17})$/.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const usd=value=>'$'+centsToDollars(String(value));
const labels={prepare:'Draft saved',submit:'Submitted for review',accept:'Accepted',return:'Returned for correction'};
const totals=['scheduledCents','previousCents','currentCents','toDateCents','remainingCents'];
const materialTotals=['previousInstalledCents','previousStoredCents','newWorkCents','newStoredCents','storedInstalledCents','installedCents','storedCents'];
const invalid=()=>Object.assign(Error('The progress application could not be verified. Refresh the schedule and try again.'),{code:'PROGRESS_DATA'});

function entry(line){
  const work=BigInt(line?.newWorkCents??line?.currentCents??'0')+BigInt(line?.storedInstalledCents??'0');
  return {work:centsToDollars(String(work)),stored:centsToDollars(line?.newStoredCents??'0'),
    transfer:centsToDollars(line?.storedInstalledCents??'0'),reference:line?.storageEvidence?.reference??'',
    location:line?.storageEvidence?.location??'',installation:line?.installationReference??''};
}
function assess(line,values){
  let work,stored,transfer;
  try{
    [work,stored,transfer]=[values.work,values.stored,values.transfer].map(v=>{
      const n=dollarsToCents(v);if(!cents(n))throw Error();return BigInt(n);
    });
  }catch{return {issue:'Enter a nonnegative dollar amount with up to two decimal places for each work item.'};}
  const opening=BigInt(line.previousStoredCents??'0'),available=BigInt(line.remainingCents);
  if(transfer>opening)return {issue:'Installation exceeds previously accepted storage for '+line.key+'.'};
  if(transfer>work)return {issue:'Include the materials installed from storage in current work for '+line.key+'.'};
  const gross=work-transfer+stored;
  if(gross>available)return {issue:'Current work exceeds the amount remaining for '+line.key+'.'};
  const reference=values.reference.trim(),location=values.location.trim(),installation=values.installation.trim();
  if(stored>0n&&(!reference||!location))return {issue:'Enter the material evidence and storage location for '+line.key+'.'};
  if(transfer>0n&&!installation)return {issue:'Enter the installation reference for '+line.key+'.'};
  return {gross,transfer,closing:opening+stored-transfer,payload:{key:line.key,newWorkCents:String(work-transfer),
    newStoredCents:String(stored),storedInstalledCents:String(transfer),storageEvidence:stored>0n?{reference,location}:null,installationReference:transfer>0n?installation:null}};
}

function checkEvent(e){
  if(!e||!hash(e.sha256)||!hash(e.scheduleSha256)||!Number.isSafeInteger(e.revision)||e.revision<1||
    !Object.hasOwn(labels,e.action)||!Number.isSafeInteger(e.applicationNumber)||e.applicationNumber<1||
    !Array.isArray(e.lines)||!e.lines.length||e.lines.length>100||!e.totals)throw invalid();
  const sums=Object.fromEntries(totals.map(k=>[k,0n]));
  for(const l of e.lines){
    if(!l||typeof l.key!=='string'||typeof l.description!=='string'||!totals.every(k=>cents(l[k]))||
      BigInt(l.previousCents)+BigInt(l.currentCents)!==BigInt(l.toDateCents)||
      BigInt(l.toDateCents)+BigInt(l.remainingCents)!==BigInt(l.scheduledCents))throw invalid();
    for(const k of totals)sums[k]+=BigInt(l[k]);
  }
  if(!totals.every(k=>String(sums[k])===e.totals[k]))throw invalid();
  if('storedCents' in e.totals){
    const sums=Object.fromEntries(materialTotals.map(k=>[k,0n]));
    for(const l of e.lines){
      if(!materialTotals.every(k=>cents(l[k])))throw invalid();
      const [oldWork,oldStored,work,stored,transfer,endWork,endStored]=materialTotals.map(k=>BigInt(l[k]));
      if(oldWork+oldStored!==BigInt(l.previousCents)||transfer>oldStored||work+stored!==BigInt(l.currentCents)||
         oldStored+stored-transfer!==endStored||oldWork+work+transfer!==endWork||endStored+endWork!==BigInt(l.toDateCents))throw invalid();
      for(const k of materialTotals)sums[k]+=BigInt(l[k]);
    }
    if(!materialTotals.every(k=>String(sums[k])===e.totals[k]))throw invalid();
  }
  if(Object.hasOwn(e,'retainageRelease')){
    if(!validRecordedRelease(e.totals,e.retainage,e.retainageRelease))throw invalid();
  }else if(e.retainage!=null&&!validRecordedRetainage(e.totals,e.retainage))throw invalid();
}

function RetainageSummary({amounts,catchup=0n}){
  const r=amounts;
  const categories=[
    ['Installed work',r.installedBps,r.previousInstalledHeldCents,r.installedHeldCents],
    ['Stored materials',r.storedBps,r.previousStoredHeldCents,r.storedHeldCents]
  ];
  return <section aria-label="Retainage summary"><div style={{overflowX:'auto'}}><table><caption>Retainage on this application</caption>
    <thead><tr>{['Category','Contract rate','Previously held','Change this period','Held to date'].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
    <tbody>{categories.map(([name,rate,prior,closing])=><tr key={name}><th scope="row">{name}</th><td>{displayRate(rate)}%</td><td>{usd(prior)}</td>
      <td>{signedDollars(BigInt(closing)-BigInt(prior))}</td><td>{usd(closing)}</td></tr>)}</tbody>
    <tfoot><tr><th scope="row" colSpan={2}>Total retainage</th><td>{usd(BigInt(r.previousInstalledHeldCents)+BigInt(r.previousStoredHeldCents))}</td><td>{signedDollars(r.changeHeldCents)}</td><td>{usd(r.totalHeldCents)}</td></tr></tfoot>
    </table></div>
    {r.releasedToDateCents&&r.releasedToDateCents!=='0'&&<p>Retainage released to date {usd(r.releasedToDateCents)}. The remaining hold reflects this credit.</p>}
    {catchup>0n&&<p>Retainage on previously accepted amounts at these rates is {usd(catchup)}. This application is the first to record that hold.</p>}
    <p><strong>Net this period {signedDollars(r.currentNetCents)}</strong> · Net to date {usd(r.netToDateCents)}</p>
    {BigInt(r.currentNetCents)<0n&&<p>The increase in retainage exceeds the value newly applied this period.</p>}
  </section>;
}

function Application({event,heading}){
  const release=event.retainageRelease;
  return <section><h4>{heading} · Application {event.applicationNumber}</h4>
    <p>{labels[event.action]} · Through {event.throughDate} · Schedule revision {event.scheduleRevision}</p>
    {release&&<section aria-label="Retainage release details"><h5>{event.retainage.totalHeldCents==='0'?'Final':'Partial'} retainage release</h5>
      <dl><dt>Release amount</dt><dd>{usd(release.amountCents)}</dd>
        <dt>Hold at contract rates</dt><dd>{usd(release.formulaHeldCents)}</dd>
        <dt>Previously released</dt><dd>{usd(release.previousReleasedCents)}</dd>
        <dt>Released to date on this application</dt><dd>{usd(release.releasedToDateCents)}</dd>
        <dt>Release condition met</dt><dd>{release.condition}</dd>
        <dt>Authorization reference</dt><dd>{release.authorityReference}</dd></dl></section>}
    <div style={{overflowX:'auto'}}><table><caption>Application amounts in USD</caption><thead><tr>
      {['Work item','Scheduled','Previously accepted','Newly applied','To date','Remaining'].map(label=><th key={label} scope="col">{label}</th>)}
    </tr></thead><tbody>{event.lines.map(l=><tr key={l.key}><th scope="row">{l.key} · {l.description}</th>{totals.map(k=><td key={k}>{usd(l[k])}</td>)}</tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th>{totals.map(k=><td key={k}>{usd(event.totals[k])}</td>)}</tr></tfoot></table></div>
    {'storedCents' in event.totals&&<><p>Installed to date {usd(event.totals.installedCents)} · Currently stored {usd(event.totals.storedCents)}</p>
      {event.lines.filter(l=>[l.previousStoredCents,l.newStoredCents,l.storedInstalledCents].some(v=>v!=='0')).map(l=><div key={l.key}>
        <strong>{l.key} · {l.description}</strong><p>Opening storage {usd(l.previousStoredCents)} · Added {usd(l.newStoredCents)} · Installed from storage {usd(l.storedInstalledCents)} · Closing storage {usd(l.storedCents)}</p>
        {l.storageEvidence&&<p>Material evidence · {l.storageEvidence.reference} · Storage location · {l.storageEvidence.location}</p>}
        {l.installationReference&&<p>Installation reference · {l.installationReference}</p>}</div>)}</>}
    {event.retainage?<RetainageSummary amounts={event.retainage} catchup={event.retainage.acknowledgedPriorBalance?openingHold(event.totals,event.retainage):0n}/>:<p>Retainage was not recorded on this application.</p>}
    <p>{event.notes}</p></section>;
}

export default function CommercialProgressApplications({record,schedule,ctx,api,onFailure}){
  const [report,setReport]=useState(null),[history,setHistory]=useState(null),[amounts,setAmounts]=useState([]);
  const [trackHold,setTrackHold]=useState(false),[rates,setRates]=useState({installed:'',stored:''}),[ackPrior,setAckPrior]=useState(false);
  const [releaseAmount,setReleaseAmount]=useState(''),[releaseCondition,setReleaseCondition]=useState(''),[authorityReference,setAuthorityReference]=useState('');
  const [applicationType,setApplicationType]=useState('work'),[releaseDate,setReleaseDate]=useState(''),[releaseNotes,setReleaseNotes]=useState('');
  const [date,setDate]=useState(''),[notes,setNotes]=useState(''),[decision,setDecision]=useState(''),[reviewNotes,setReviewNotes]=useState('');
  const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const url='/v1/contracts/'+encodeURIComponent(record.id)+'/commercial-progress';
  async function session(signal){
    const r=await api.request('/auth/session',{signal});
    if(!sameReviewScope(ctx,r?.context)||!r.csrfToken)throw Object.assign(Error('Your access changed. Reopen the contract.'),{status:403});
    return r.csrfToken;
  }
  async function load(signal,token){
    const r=await api.request(url,{signal});
    if(r?.contractId!==record.id||r.financialEffect!=='none'||!hash(r.basisSha256)||
       !Number.isSafeInteger(r.revision)||r.revision<0||(r.revision===0?r.latest!==null:r.latest?.revision!==r.revision)||
       !['canPrepare','canSubmit','canReview'].every(k=>typeof r[k]==='boolean')||
       ('canPrepareRelease' in r&&typeof r.canPrepareRelease!=='boolean'))throw invalid();
    if(r.scheduleSha256!==schedule.sha256||r.scheduleRevision!==schedule.revision)
      throw Object.assign(Error('The accepted schedule changed. Refresh the schedule of values before continuing.'),{status:409});
    if(!Array.isArray(r.lines)||(!r.blockedReason&&r.lines.length!==schedule.lines.length)||
       r.lines.some((l,i)=>l.key!==schedule.lines[i]?.key||l.scheduledCents!==schedule.lines[i]?.scheduledCents||
         !cents(l.previousCents)||!cents(l.remainingCents)||BigInt(l.previousCents)+BigInt(l.remainingCents)!==BigInt(l.scheduledCents)||
         (('previousStoredCents' in l||'previousInstalledCents' in l)&&(!cents(l.previousStoredCents)||!cents(l.previousInstalledCents)||
           BigInt(l.previousStoredCents)+BigInt(l.previousInstalledCents)!==BigInt(l.previousCents)))))throw invalid();
    if(r.latest)checkEvent(r.latest);
    if(r.effective)checkEvent(r.effective);
    if(r.canPrepareRelease){
      const held=r.effective?.retainage?.totalHeldCents;
      const openJob=r.lines.some(l=>l.remainingCents!=='0'||l.previousStoredCents!=='0');
      const limit=r.releaseLimitCents??held;
      if(r.blockedReason||!r.lines.length||!cents(held)||!cents(limit)||limit==='0'||
        BigInt(limit)!==BigInt(held)-(openJob?1n:0n))throw invalid();
    }
    if(await session(signal)!==token)throw Object.assign(Error('Your session changed. Reopen the contract.'),{status:403});
    signal.throwIfAborted();
    const editing=r.latest&&r.latest.action!=='accept'&&r.latest.scheduleSha256===r.scheduleSha256;
    const release=editing?r.latest.retainageRelease:null;
    setApplicationType(release||!r.canPrepare&&r.canPrepareRelease?'release':'work');
    setReleaseDate(release?r.latest.throughDate:'');setReleaseNotes('');
    setReleaseAmount(release?centsToDollars(release.amountCents):'');
    setReleaseCondition(release?.condition??'');setAuthorityReference(release?.authorityReference??'');
    const terms=(editing?r.latest.retainage:null)??r.effective?.retainage;
    setTrackHold(!!terms);
    setRates(terms?{installed:displayRate(terms.installedBps),stored:displayRate(terms.storedBps)}:{installed:'',stored:''});
    setAckPrior(!!(editing&&r.latest.retainage?.acknowledgedPriorBalance));
    setReport(r);setHistory(null);setNotes('');setReviewNotes('');setDecision('');
    setDate(editing&&!release?r.latest.throughDate:'');
    setAmounts(r.lines.map((l,i)=>entry(editing&&!release?r.latest.lines[i]:null)));
  }
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');setMessage('');
    try{const token=await session(ctrl.signal);ctrl.signal.throwIfAborted();await work(ctrl.signal,token);}
    catch(e){
      if(ctrl.signal.aborted)return;
      if([401,403,404,409,422].includes(e.status)||e.code==='PROGRESS_DATA'||e.code?.includes('INTEGRITY')){
        setReport(null);setHistory(null);setUncertain(false);pending.current=null;
      }
      if([401,403,404].includes(e.status))onFailure?.(e);
      setError(e.message||'Unable to load the progress application.');
    }finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  const refresh=()=>run((signal,token)=>load(signal,token));
  const latest=report?.latest,lastAccepted=report?.effective;
  const canPrepare=report?.canPrepare&&!report.blockedReason&&ctx.grants.includes('commercial-schedules:write');
  const canPrepareRelease=report?.canPrepareRelease&&!report.blockedReason&&ctx.grants.includes('commercial-schedules:write');
  const editingRelease=applicationType==='release'&&canPrepareRelease;
  const editingWork=applicationType==='work'&&canPrepare;
  const canSubmit=report?.canSubmit&&!report.blockedReason&&ctx.grants.includes('commercial-schedules:submit');
  const canReview=report?.canReview&&!report.blockedReason&&ctx.grants.includes('commercial-schedules:review')&&latest?.preparedBy!==ctx.subject&&latest?.actor!==ctx.subject;
  const entered=(report?.lines??[]).map((l,i)=>assess(l,amounts[i]??entry()));
  let issue=entered.find(v=>v.issue)?.issue??'';
  const currentTotal=entered.reduce((sum,v)=>sum+(v.gross??0n),0n);
  const activity=entered.some(v=>v.gross>0n||v.transfer>0n);
  const lockedRates=lastAccepted?.retainage,installedBps=readRate(rates.installed),storedBps=readRate(rates.stored);
  const releaseLimit=report?.releaseLimitCents??lockedRates?.totalHeldCents;
  const releasePreview=editingRelease?previewRelease(releaseAmount,lockedRates.totalHeldCents,releaseLimit):null;
  let holdPreview=null,catchup=0n;
  if(editingWork&&trackHold&&!issue){
    if(installedBps===null||storedBps===null)issue='Enter both retainage rates from 0% to 100% with up to two decimal places.';
    else{
      const lines=report?.lines??[];
      const previousStored=lines.reduce((s,l)=>s+BigInt(l.previousStoredCents??'0'),0n);
      const previous=lines.reduce((s,l)=>s+BigInt(l.previousCents),0n);
      const closingStored=entered.reduce((s,l)=>s+l.closing,0n);
      const gross=previous+currentTotal;
      const values={previousInstalledCents:previous-previousStored,previousStoredCents:previousStored,
        currentCents:currentTotal,toDateCents:gross,installedCents:gross-closingStored,storedCents:closingStored};
      const terms={installedBps,storedBps};
      holdPreview=retainageAmounts(values,terms,lockedRates,lockedRates?.releasedToDateCents??lastAccepted?.retainageRelease?.releasedToDateCents??'0');
      catchup=lockedRates?0n:openingHold(values,terms);
      if(catchup>0n&&!ackPrior)issue='Confirm the hold on previously accepted amounts before saving.';
    }
  }
  const setField=(i,key,value)=>setAmounts(rows=>rows.map((v,n)=>n===i?{...v,[key]:value}:v));
  if(!issue&&date&&(date<schedule.throughDate||lastAccepted&&date<=lastAccepted.throughDate))issue='Choose a date on or after the schedule date and after the last accepted application.';
  const ratesChanged=trackHold!==!!latest?.retainage||trackHold&&(installedBps!==latest?.retainage?.installedBps||storedBps!==latest?.retainage?.storedBps||
    (catchup>0n&&ackPrior)!==!!latest?.retainage?.acknowledgedPriorBalance);
  const releaseDateInvalid=releaseDate&&(releaseDate<schedule.throughDate||lastAccepted&&releaseDate<=lastAccepted.throughDate);
  const dirtyRelease=editingRelease&&canSubmit&&(!latest.retainageRelease||releaseDate!==latest.throughDate||releaseNotes.trim()||
    releasePreview?.amountCents!==latest.retainageRelease?.amountCents||releaseCondition.trim()!==latest.retainageRelease?.condition||
    authorityReference.trim()!==latest.retainageRelease?.authorityReference);
  const dirty=dirtyRelease||editingWork&&canSubmit&&(!!latest.retainageRelease||date!==latest.throughDate||notes.trim()||ratesChanged||entered.some((v,i)=>{
    const original=assess(report.lines[i],entry(latest.lines[i]));
    return !v.payload||JSON.stringify(v.payload)!==JSON.stringify(original.payload);
  }));
  function save(action){
    void run(async(signal,token)=>{
      if(!pending.current){
        const preparationNotes=editingRelease?releaseNotes:notes;
        const payload={action,expectedRevision:report.revision,expectedSha256:latest?.sha256??null,basisSha256:report.basisSha256,notes:(action==='prepare'?preparationNotes:reviewNotes).trim()};
        if(action==='prepare'&&editingRelease){
          if(!releasePreview)return;
          Object.assign(payload,{throughDate:releaseDate,retainageRelease:{amountCents:releasePreview.amountCents,condition:releaseCondition.trim(),authorityReference:authorityReference.trim()}});
        }else if(action==='prepare'){
          Object.assign(payload,{throughDate:date,lines:entered.map(v=>v.payload)});
          if(trackHold)payload.retainageRates={installedBps,storedBps};
          if(catchup>0n&&ackPrior)payload.acknowledgePriorRetainage=true;
        }
        pending.current={body:JSON.stringify(payload),key:crypto.randomUUID(),action};
      }
      const cmd=pending.current;
      try{
        const out=await api.request(url,{method:'POST',signal,body:cmd.body,headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':cmd.key}});
        checkEvent(out?.event);
        if(out.event.action!==cmd.action||out.event.revision!==report.revision+1)throw invalid();
        await load(signal,token);pending.current=null;setUncertain(false);setMessage(labels[cmd.action]+'.');
      }catch(e){
        if(!signal.aborted){const unknown=!e.status||e.status>=500;setUncertain(unknown);if(!unknown)pending.current=null;}
        throw e;
      }
    });
  }
  function moreHistory(){
    void run(async(signal,token)=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(url+'/history?limit=25'+(before?'&beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||page.items.length>25)throw invalid();
      let expected=before??report.revision+1;
      for(const e of page.items){checkEvent(e);if(e.revision!==--expected)throw Object.assign(Error('Application history changed. Refresh applications.'),{status:409});}
      if(page.nextBeforeRevision!==null&&(!page.items.length||page.nextBeforeRevision!==expected))throw invalid();
      if(await session(signal)!==token)throw Object.assign(Error('Your session changed. Reopen the contract.'),{status:403});
      signal.throwIfAborted();setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  const locked=busy||uncertain;
  return <section className="card padded protected-form" aria-label="Commercial progress applications"><h3>Commercial progress applications</h3>
    <RetainageAgingReport key={JSON.stringify([record.id,ctx])} api={api} path={'/v1/contracts/'+encodeURIComponent(record.id)+'/retainage-aging'}
      side="customer" title="Customer retainage aging" onFailure={onFailure}/>
    <button type="button" className="button secondary" disabled={locked} onClick={refresh}>{report||error?'Refresh applications':'Open progress applications'}</button>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {uncertain&&<p role="alert">The save may have completed. <button type="button" disabled={busy} onClick={()=>save(pending.current.action)}>Retry application save</button></p>}
    {report&&<>
      <p>Record installed work and stored materials against accepted schedule revision {schedule.revision}. Each transfer moves previously applied value from storage to installed work.</p>
      {report.blockedReason&&<p role="status">{report.blockedReason}</p>}
      {lastAccepted&&<CommercialProgressReconciliation key={lastAccepted.sha256+schedule.sha256}
        {...{record,schedule,ctx,api}} progress={lastAccepted} onAccepted={refresh} onFailure={e=>{
          setReport(null);setHistory(null);setAmounts([]);pending.current=null;setUncertain(false);onFailure?.(e);
        }}/>}
      {lastAccepted&&<Application event={lastAccepted} heading="Last accepted progress"/>}
      {latest&&latest.revision!==lastAccepted?.revision&&<Application event={latest} heading="Latest progress"/>}
      {canPrepare&&canPrepareRelease&&<fieldset disabled={locked}><legend>Application type</legend>
        <label><input type="radio" name="commercial-application-type" checked={applicationType==='work'} onChange={()=>setApplicationType('work')}/> Work and stored materials</label>
        <label><input type="radio" name="commercial-application-type" checked={applicationType==='release'} onChange={()=>setApplicationType('release')}/> Retainage release</label>
        {canSubmit&&((applicationType==='release')!==!!latest.retainageRelease)&&<p>Saving this application will replace the current draft.</p>}
      </fieldset>}
      {editingWork&&<form onSubmit={e=>{e.preventDefault();save('prepare');}}><fieldset disabled={locked}><legend>Prepare installed work</legend>
        <label>Application through date<input type="date" min={schedule.throughDate} required value={date} onChange={e=>setDate(e.target.value)}/></label>
        {report.lines.map((l,i)=><fieldset key={l.key}><legend>{l.key} · {l.description}</legend>
          <p>Scheduled {usd(l.scheduledCents)} · Previously accepted {usd(l.previousCents)} · Available {usd(l.remainingCents)} · Previously stored {usd(l.previousStoredCents??'0')}</p>
          <label>Current work for {l.key} (USD)<input aria-describedby={'work-hint-'+l.key} inputMode="decimal" required maxLength={20} value={amounts[i]?.work??''} onChange={e=>setField(i,'work',e.target.value)}/></label>
          <small id={'work-hint-'+l.key}>Enter the full value installed this period, including materials taken from storage.</small>
          <label>Installed from storage for {l.key} (USD)<input inputMode="decimal" required maxLength={20} value={amounts[i]?.transfer??''} onChange={e=>setField(i,'transfer',e.target.value)}/></label>
          {/[1-9]/.test(amounts[i]?.transfer??'')&&<label>Installation reference for {l.key}<input required maxLength={200} value={amounts[i].installation} onChange={e=>setField(i,'installation',e.target.value)}/></label>}
          <label>New stored materials for {l.key} (USD)<input inputMode="decimal" required maxLength={20} value={amounts[i]?.stored??''} onChange={e=>setField(i,'stored',e.target.value)}/></label>
          {/[1-9]/.test(amounts[i]?.stored??'')&&<><label>Material evidence for {l.key}<input required maxLength={200} placeholder="Delivery ticket or receipt reference" value={amounts[i].reference} onChange={e=>setField(i,'reference',e.target.value)}/></label>
            <label>Storage location for {l.key}<input required maxLength={200} value={amounts[i].location} onChange={e=>setField(i,'location',e.target.value)}/></label></>}
          {!entered[i].issue&&<><p>Less previously applied storage {usd(entered[i].transfer)} · Newly applied {usd(entered[i].gross)} · Closing storage {usd(entered[i].closing)}</p><small>To date {usd(BigInt(l.previousCents)+entered[i].gross)} · Remaining after this period {usd(BigInt(l.remainingCents)-entered[i].gross)}</small></>}
        </fieldset>)}
        <fieldset><legend>Commercial retainage</legend>
          {lockedRates?<p>Accepted rates apply to this application.</p>:<label><input type="checkbox" checked={trackHold} onChange={e=>{setTrackHold(e.target.checked);setAckPrior(false);}}/> Track retainage on this application</label>}
          {trackHold&&<>
            {!lockedRates&&<p>Enter the rates from the contract. Once accepted, these rates carry forward to later applications.</p>}
            <label>Installed work retainage (%)<input inputMode="decimal" maxLength={6} required readOnly={!!lockedRates} value={rates.installed} onChange={e=>{setRates({...rates,installed:e.target.value});setAckPrior(false);}}/></label>
            <label>Stored materials retainage (%)<input inputMode="decimal" maxLength={6} required readOnly={!!lockedRates} value={rates.stored} onChange={e=>{setRates({...rates,stored:e.target.value});setAckPrior(false);}}/></label>
            {holdPreview&&<RetainageSummary amounts={holdPreview} catchup={catchup}/>}
            {catchup>0n&&<label><input type="checkbox" checked={ackPrior} onChange={e=>setAckPrior(e.target.checked)}/> Apply these rates to previously accepted amounts</label>}
          </>}
        </fieldset>
        <p aria-live="polite">{issue||'Total newly applied this period '+usd(currentTotal)}</p>
        <label>Preparation notes<textarea required maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        <button className="button primary" disabled={!!issue||!activity||!date||!notes.trim()}>Save application draft</button>
      </fieldset></form>}
      {editingRelease&&<form onSubmit={e=>{e.preventDefault();save('prepare');}}><fieldset disabled={locked}><legend>Prepare retainage release</legend>
        {releaseLimit!==lockedRates.totalHeldCents?<p>Outstanding retainage {usd(lockedRates.totalHeldCents)} · Maximum partial release <strong>{usd(releaseLimit)}</strong>. Keep at least one cent held while work or stored materials remain.</p>:
          <p>The accepted schedule is fully installed. Available retainage is <strong>{usd(lockedRates.totalHeldCents)}</strong>.</p>}
        <label>Release through date<input type="date" min={schedule.throughDate} required value={releaseDate} onChange={e=>setReleaseDate(e.target.value)}/></label>
        {releaseDateInvalid&&<p role="status">Choose a date on or after the schedule date and after the last accepted application.</p>}
        <label>Release amount (USD)<input required inputMode="decimal" value={releaseAmount} maxLength={20} onChange={e=>setReleaseAmount(e.target.value)}/></label>
        {releaseAmount&&!releasePreview&&<p role="status">Enter an amount greater than zero and within the available retainage.</p>}
        {releasePreview&&<p aria-live="polite">Net this period {usd(releasePreview.amountCents)} · Remaining held after release {usd(releasePreview.remainingCents)}</p>}
        <label>Release condition met<input required maxLength={200} placeholder="Condition satisfied under the contract" value={releaseCondition} onChange={e=>setReleaseCondition(e.target.value)}/></label>
        <label>Authorization reference<input required maxLength={200} placeholder="Signed approval or other supporting record" value={authorityReference} onChange={e=>setAuthorityReference(e.target.value)}/></label>
        <label>Preparation notes<textarea required maxLength={1000} value={releaseNotes} onChange={e=>setReleaseNotes(e.target.value)}/></label>
        <button className="button primary" disabled={!releasePreview||!releaseDate||releaseDateInvalid||!releaseCondition.trim()||!authorityReference.trim()||!releaseNotes.trim()}>Save release draft</button>
      </fieldset></form>}
      {(canSubmit||canReview)&&<form onSubmit={e=>{e.preventDefault();save(canReview?decision:'submit');}}><fieldset disabled={locked}><legend>{canReview?'Independent application review':'Submit this application'}</legend>
        {canReview&&<label>Review decision<select required value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose a decision</option><option value="accept">Accept application</option><option value="return">Return for correction</option></select></label>}
        <label>{canReview?'Review notes':'Submission notes'}<textarea required maxLength={1000} value={reviewNotes} onChange={e=>setReviewNotes(e.target.value)}/></label>
        {dirty&&<p>Save your draft changes before submitting.</p>}
        <button className="button primary" disabled={!!dirty||!reviewNotes.trim()||canReview&&!decision}>{canReview?'Save application decision':'Submit application for review'}</button>
      </fieldset></form>}
      {latest?.state==='in_review'&&!canReview&&<p>A different reviewer can accept or return this application.</p>}
      {report.revision>0&&(!history||history.nextBeforeRevision!==null)&&<button type="button" className="button secondary" disabled={locked} onClick={moreHistory}>{history?'Load earlier application revisions':'View application history'}</button>}
      {history&&<ol aria-label="Progress application history">{history.items.map(e=><li key={e.id}><details><summary>Revision {e.revision} · {labels[e.action]}</summary><Application event={e} heading="Saved progress"/></details></li>)}</ol>}
    </>}
  </section>;
}
