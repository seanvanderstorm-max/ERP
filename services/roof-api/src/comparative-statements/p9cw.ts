import {classifications,movementRow} from './cash-class.js';
import {conflict,rule} from './model.js';
import {allocateActivity,availableEffect} from './split-movements.js';
export const actions=[rule('P9CW',(env,d)=>{
  const row=movementRow(env,d.code),bucket=d.bucket;
  if(classifications(env).get(row.code)==='cash')return conflict('Remove the cash designation before assigning an activity.');
  if((row.classification==='equity')!==(bucket==='equity'))return conflict('Equity accounts require the equity movement classification.');
  const {data,components}=allocateActivity(env,row,d);
  return {data,result:{changeCents:row.changeCents,remainingCashEffectCents:String(availableEffect(env,row)),components,
    priorSeal:env.book.priorClose.seal,currentSeal:env.book.currentClose.seal}};
})];
