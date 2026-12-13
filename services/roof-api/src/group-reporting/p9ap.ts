import {layer} from './elimination.js';import {eventField,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AP',action:'eliminate_service',title:'Eliminate internal service income and expense',scope:'group',fields:[eventField('match','Matched service','match_reciprocal'),noteField],async execute(env,d){
 const elimination=layer(env,d.match,'activity');return {data:{match:elimination.match,reason:note(d.reason)},result:{elimination}};}}];
