import React,{lazy,Suspense,useId,useState} from 'react';
import {availableCashSections} from './lib/cash-sections.mjs';

const Forecast=lazy(()=>import('./CashForecastWorkspace.jsx'));
const Payments=lazy(()=>import('./CashPreparationWorkspace.jsx'));
const JobCosts=lazy(()=>import('./CashJobCostComparison.jsx'));

export default function CashWorkspace({api,ctx,onFailure,jobs,initialSection,initialInvoice}){
  const tabs=availableCashSections(ctx.grants);
  const requested=initialInvoice?'payments':initialSection;
  const first=tabs.find(t=>t.id===requested)?.id??tabs[0]?.id;
  const [selected,select]=useState(first),[visited,remember]=useState(()=>new Set([first]));
  const prefix=useId();
  const active=tabs.some(t=>t.id===selected)?selected:first;
  function show(id){select(id);remember(prev=>new Set([...prev,id]));}
  function keyboard(e,index){
    const positions={ArrowRight:(index+1)%tabs.length,ArrowLeft:(index+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1};
    if(!(e.key in positions))return;
    const id=tabs[positions[e.key]].id;
    e.preventDefault();show(id);document.getElementById(prefix+'-tab-'+id)?.focus();
  }
  if(!tabs.length)return <p role="status">Cash workspace access is required.</p>;
  return <section aria-label="Cash forecast and payments">
    <div className="protected-actions" role="tablist" aria-label="Cash workspace sections">{tabs.map((tab,i)=>
      <button type="button" role="tab" aria-selected={active===tab.id} aria-controls={prefix+'-panel-'+tab.id}
        id={prefix+'-tab-'+tab.id} tabIndex={active===tab.id?0:-1} key={tab.id} className={'button '+(active===tab.id?'primary':'secondary')}
        onClick={()=>show(tab.id)} onKeyDown={e=>keyboard(e,i)}>{tab.label}</button>)}</div>
    {tabs.map(tab=><div key={tab.id} role="tabpanel" hidden={active!==tab.id} id={prefix+'-panel-'+tab.id} aria-labelledby={prefix+'-tab-'+tab.id}>
      {(visited.has(tab.id)||active===tab.id)&&<Suspense fallback={<p role="status">Loading {tab.label.toLowerCase()}…</p>}>
        {tab.id==='forecast'?<Forecast {...{api,ctx,onFailure,jobs}}/>:tab.id==='payments'?<Payments {...{api,ctx,onFailure,initialInvoice}}/>:<JobCosts {...{api,ctx,onFailure}}/>}
      </Suspense>}</div>)}
  </section>;
}
