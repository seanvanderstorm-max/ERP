import {normalizedRows} from './accounts.js';import {support} from './support.js';
import {adjustmentContext} from './adjustment-context.js';
import {bad,conflict,edition,eventField,field,historical,note,noteField,wording,type Rule,type V} from './model.js';
export const actions:Rule[]=[{phase:'P9AR',action:'propose_adjustment',title:'Prepare a supported group-only adjustment',scope:'group',
 fields:[field('label','Adjustment reference','text'),field('rows','Group adjustment account rows','rows'),field('evidence','Group adjustment document','document'),{...eventField('replaces','Returned proposal to replace','propose_adjustment'),optional:true},noteField],
 async retained(env,e){await support(env,e.data.evidence,false);},
 async execute(env,d){const label=wording(d.label,160,'a unique adjustment reference'),amounts=normalizedRows(d.rows);if(amounts.totalDebitCents==='0'||amounts.rows.length<2||amounts.rows.some(r=>r.debitCents==='0'&&r.creditCents==='0'))return bad('Provide at least two nonzero balanced adjustment lines.');
 if(amounts.rows.some(r=>!env.book.accounts?.some((a:V)=>a.code===r.code)))return conflict('Each adjustment must use an existing group account.');
 const prior=env.history.findLast(e=>e.action==='propose_adjustment'&&e.data.label.toLowerCase()===label.toLowerCase());
 if(prior){if(!d.replaces||historical(env,d.replaces,'propose_adjustment').sha256!==prior.sha256||!env.history.some(e=>e.action==='reject_adjustment'&&e.data.adjustment.sha256===prior.sha256))return conflict('Select the latest returned proposal to reuse its reference.');}
 else if(d.replaces)return conflict('The new reference differs from the returned proposal.');
 const evidence=await support(env,d.evidence,true);return {data:{label,rows:amounts.rows,evidence,replaces:prior?edition(prior):null,reason:note(d.reason)},result:{label,...amounts,state:'pending',basisSha256:adjustmentContext(env),financialEffect:'group_only'}};}}];
