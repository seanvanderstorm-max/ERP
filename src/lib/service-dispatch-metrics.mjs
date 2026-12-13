export const dispatchMetrics=[
  {key:'total',title:'All tickets',action:'Show all tickets',filters:{status:'all'}},
  {key:'open',title:'Open',action:'Show open tickets',base:'total'},
  {key:'closed',title:'Closed',action:'Show closed tickets',base:'total',filters:{status:'closed'}},
  {key:'urgent',title:'Urgent',action:'Show urgent tickets',base:'open',filters:{priority:'urgent'}},
  {key:'overdue',title:'Overdue',action:'Show overdue tickets',base:'open',filters:{due:'overdue'}},
  {key:'dueToday',title:'Due on selected date',action:'Show tickets due on selected date',base:'open',filters:{due:'today'}},
  {key:'onHold',title:'On weather hold',action:'Show tickets on hold',base:'open',filters:{hold:'held'}},
  {key:'undated',title:'No due date',action:'Show undated tickets',base:'open',filters:{due:'undated'}}
];
const invalid=()=>{throw Error('The service operations totals could not be verified. Refresh dispatch.');};
export const metricQuery=asOf=>'/v1/service-dispatch/metrics?'+new URLSearchParams({asOf});
export function isDispatchDrilldown(current,target){
  return ['asOf','status','priority','hold','due'].every(k=>current[k]===target[k]);
}
export function verifyDispatchMetrics(result,asOf){
  if(!result||result.asOf!==asOf||!result.counts||!result.drilldowns)invalid();
  const {counts,drilldowns}=result;
  for(const metric of dispatchMetrics){
    const value=counts[metric.key],target=drilldowns[metric.key];
    if(!Number.isSafeInteger(value)||value<0||metric.base&&value>counts[metric.base])invalid();
    const expected={asOf,status:'open',priority:'all',hold:'all',due:'all',...metric.filters};
    if(!target||Object.keys(target).length!==5||!isDispatchDrilldown(expected,target))invalid();
  }
  if(counts.total!==counts.open+counts.closed||counts.overdue+counts.dueToday+counts.undated>counts.open)invalid();
  return result;
}
const percent=new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:1});
export function metricShare(metric,counts){
  if(!metric.base)return '';
  const base=counts[metric.base],label=metric.base==='open'?'open tickets':'tickets';
  if(!base)return '— · no '+label;
  return percent.format(counts[metric.key]/base)+' of '+(metric.base==='open'?label:'all tickets');
}
