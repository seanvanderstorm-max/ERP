import {layer} from './elimination.js';import {eventField,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AO',action:'eliminate_reciprocal',title:'Eliminate due-to and due-from balances',scope:'group',fields:[eventField('match','Matched service','match_reciprocal'),noteField],async execute(env,d){
 const elimination=layer(env,d.match,'balance');return {data:{match:elimination.match,reason:note(d.reason)},result:{elimination}};}}];
