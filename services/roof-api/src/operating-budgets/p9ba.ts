import {month,note,rule,wording,type Rule} from './model.js';
export const actions:Rule[]=[rule('P9BA',(_env,d)=>{
  const title=wording(d.title,160,'a budget name'),startMonth=month(d.startMonth);
  const [year,first]=startMonth.split('-').map(Number) as [number,number];
  const months=Array.from({length:12},(_,i)=>new Date(Date.UTC(year,first-1+i,1)).toISOString().slice(0,7));
  const periodStart=startMonth+'-01',periodEnd=new Date(Date.UTC(year,first+11,0)).toISOString().slice(0,10);
  return {data:{title,startMonth,reason:note(d.reason)},result:{set:{title,startMonth,months,periodStart,periodEnd,currency:'USD',state:'draft'}}};
})];
