import {classes,code} from './accounts.js';
import {bad,conflict,field,note,noteField,wording,type Rule,type V} from './model.js';
export const actions:Rule[]=[{phase:'P9AE',action:'define_group_account',title:'Define a group reporting account',scope:'group',
 fields:[field('code','Group account code','text'),field('label','Group account name','text'),field('classification','Financial statement class','select',classes),noteField],
 async execute(env,d){if(!env.book.calendar)return conflict('Establish the reporting calendar first.');if(!classes.includes(d.classification))return bad('Choose a financial statement class.');
 const account={code:code(d.code),label:wording(d.label,160,'the group account name'),classification:d.classification};
 const accounts:V[]=env.book.accounts??[];if(accounts.some(a=>a.code===account.code))return conflict('This group account code already has a definition.');
 return {data:{...account,reason:note(d.reason)},result:{set:{accounts:[...accounts,account].sort((a,b)=>a.code.localeCompare(b.code))}}};}}];
