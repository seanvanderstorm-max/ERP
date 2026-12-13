import {proposalHash} from '../proposals/presentation.js';
import {support} from './support.js';
import {conflict,edition,eventField,historical,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AH',action:'certify_entity_balance',title:'Certify an entity trial balance',scope:'either',review:true,
 fields:[eventField('balance','Prepared trial balance','prepare_entity_balance'),noteField],
 async execute(env,d){const b=historical(env,d.balance,'prepare_entity_balance');
 if(b.actor===env.ctx.subject)return conflict('A different controller must certify this trial balance.');
 if(b.sha256!==env.history.findLast(e=>e.action==='prepare_entity_balance')?.sha256)return conflict('Certify the latest prepared trial balance.');
 if(env.history.some(e=>e.action==='certify_entity_balance'&&e.data.balance.sha256===b.sha256))return conflict('This balance is already certified.');
 if(b.data.evidence)await support(env,b.data.evidence,true);
 return {data:{balance:edition(b),reason:note(d.reason)},result:{balance:edition(b),balanceSha256:proposalHash(b.data.rows),totalDebitCents:b.result.totalDebitCents,totalCreditCents:b.result.totalCreditCents}};}}];
