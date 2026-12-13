import {txDay} from '../cash-forecasts/model.js';
import {bad,month,note,rule,wording,type Rule} from './model.js';

export const actions:Rule[]=[rule('P9CH',(_env,d)=>{
  const current=month(d.currentMonth);
  if(current>=txDay().slice(0,7))return bad('Select a completed reporting month.');
  const [year,num]=current.split('-').map(Number) as [number,number];
  const prior=new Date(Date.UTC(year,num-2,1)).toISOString().slice(0,7);
  const title=wording(d.title,160,'a comparison name');
  const end=new Date(Date.UTC(year,num,0)).toISOString().slice(0,10);
  return {data:{title,currentMonth:current,reason:note(d.reason)},result:{set:{
    title,periods:{prior,current},periodStart:prior+'-01',periodEnd:end,currency:'USD',basis:'accrual',state:'draft',
    reportingBasis:'Sealed stand-alone company closes',priorClose:null,currentClose:null,
  }}};
})];
