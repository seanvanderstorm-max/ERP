import React,{useEffect,useId,useState} from 'react';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';
import {dispatchMetrics,isDispatchDrilldown,metricQuery,metricShare,verifyDispatchMetrics} from './lib/service-dispatch-metrics.mjs';
import './dispatch-metrics.css';

export default function DispatchMetrics({api,ctx,filters,searchActive=false,onDrilldown,onFailure}){
  const [metrics,setMetrics]=useState(null),[error,setError]=useState(''),id=useId(),asOf=filters.asOf;
  useEffect(()=>{
    const ctrl=new AbortController();
    async function refresh(){
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const result=verifyDispatchMetrics(await api.request(metricQuery(asOf),{signal:ctrl.signal}),asOf);
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(!ctrl.signal.aborted)setMetrics(result);
    }
    refresh().catch(e=>{if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure(e);}});
    return()=>ctrl.abort();
  },[api,ctx,asOf,onFailure]);
  return <section className="dispatch-metrics" aria-label="Service operations review"><h3>Service operations review</h3>
    {error?<p role="alert">{error}</p>:!metrics?<p role="status">Loading service totals…</p>:<>
      <p>Counts cover all accessible jobs. An open ticket can be urgent, overdue and on hold at the same time.</p>
      <div className="dispatch-metric-grid">{dispatchMetrics.map(metric=>{
        const target=metrics.drilldowns[metric.key],share=metricShare(metric,metrics.counts),item=id+metric.key;
        return <button type="button" key={metric.key} aria-label={metric.action} aria-describedby={item}
          aria-pressed={!searchActive&&isDispatchDrilldown(filters,target)} onClick={()=>onDrilldown(target)}>
          <span>{metric.title}</span><span id={item}><strong>{metrics.counts[metric.key].toLocaleString('en-US')}</strong>
          {share&&<small>{share}</small>}</span>
        </button>;
      })}</div>
    </>}
  </section>;
}
