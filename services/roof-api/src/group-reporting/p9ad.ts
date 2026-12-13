import {bad,conflict,field,note,noteField,wording,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AD',action:'set_reporting_calendar',title:'Set the common reporting calendar',scope:'group',
 fields:[field('basis','Reporting basis','select',['accrual']),field('periodLabel','Reporting period label','text'),noteField],
 async execute(env,d){if(d.basis!=='accrual')return bad('Choose accrual reporting for each participating company.');
 const periodLabel=wording(d.periodLabel,120,'a reporting period label'),reason=note(d.reason);
 if(env.book.calendar?.periodLabel===periodLabel)return conflict('This calendar is already recorded.');
 const calendar={periodLabel,periodStart:env.book.periodStart,periodEnd:env.book.periodEnd,basis:'accrual',currency:'USD',ownershipBps:'10000'};
 return {data:{basis:'accrual',periodLabel,reason},result:{set:{calendar}}};}}];
