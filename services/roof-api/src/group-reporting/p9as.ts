import {support} from './support.js';import {conflict,edition,eventField,historical,note,noteField,type Rule} from './model.js';
import {adjustmentContext} from './adjustment-context.js';
export const actions:Rule[]=[{phase:'P9AS',action:'approve_adjustment',title:'Independently approve a group adjustment',scope:'group',review:true,
 fields:[eventField('adjustment','Pending group adjustment','propose_adjustment'),noteField],
 async execute(env,d){const p=historical(env,d.adjustment,'propose_adjustment');if(p.actor===env.ctx.subject)return conflict('A different controller must approve the adjustment.');
 if(env.history.some(e=>['approve_adjustment','reject_adjustment'].includes(e.action)&&e.data.adjustment.sha256===p.sha256))return conflict('This adjustment already has an independent decision.');
 if(adjustmentContext(env)!==p.result.basisSha256)return conflict('The reporting basis changed. Return this proposal and prepare it against current books.');
 await support(env,p.data.evidence,true);return {data:{adjustment:edition(p),reason:note(d.reason)},result:{state:'approved',label:p.data.label,rows:p.data.rows,evidence:p.data.evidence,totalDebitCents:p.result.totalDebitCents,totalCreditCents:p.result.totalCreditCents,scope:'group_only'}};}},{
 phase:'P9AS',action:'reject_adjustment',title:'Return a proposed adjustment',scope:'group',review:true,fields:[eventField('adjustment','Pending group adjustment','propose_adjustment'),noteField],
 async execute(env,d){const p=historical(env,d.adjustment,'propose_adjustment');
 if(p.actor===env.ctx.subject||env.history.some(e=>['approve_adjustment','reject_adjustment'].includes(e.action)&&e.data.adjustment.sha256===p.sha256))return conflict('A separate reviewer must decide a pending adjustment.');
 return {data:{adjustment:edition(p),reason:note(d.reason)},result:{state:'rejected',label:p.data.label,scope:'group_only'}};}
}];
