import {finalizeBasis,grossBasis} from './aggregate.js';
import {conflict,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AK',action:'aggregate_balances',title:'Combine mapped entity trial balances',scope:'group',fields:[noteField],async execute(env,d){
 const b=grossBasis(env);if(!b.ready||!env.book.completeness?.ready||env.book.completeness.coverageSha256!==b.coverageSha256)return conflict('Review current source coverage and resolve all missing mappings and balances first.');
 const packet=finalizeBasis(b);return {data:{reason:note(d.reason)},result:{...packet,set:{grossTrialBalance:packet}}};}}];
