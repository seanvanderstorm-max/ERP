import {txDay} from '../cash-forecasts/model.js';
import {bad,month,note,rule,wording} from './model.js';
export const actions=[rule('P9DO',(_env,d)=>{
  const period=month(d.month),title=wording(d.title,160,'a statement name');
  if(period>=txDay().slice(0,7))return bad('Choose a completed calendar month.');
  const [year,m]=period.split('-').map(Number) as [number,number];
  return {data:{title,month:period,reason:note(d.reason)},result:{set:{
    title,month:period,periodStart:period+'-01',periodEnd:new Date(Date.UTC(year,m,0)).toISOString().slice(0,10),
    currency:'USD',basis:'accrual',state:'draft',close:null,accounts:[],branches:[],departments:[],centers:[],
  }}};
})];
