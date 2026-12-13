import {date,field,type Rule} from './model.js';
import {amount,why} from './lines.js';
import {businessKey,cashOut,ref,uniqueFact} from './planning.js';
export const actions:Rule[]=[{phase:'P9M',action:'plan_owner_distribution',title:'Plan an owner distribution',
 fields:[field('reference','Distribution reference','text'),field('owner','Distribution recipient','text'),field('date','Distribution date','date'),field('amountCents','Distribution amount','cents'),field('reason','Distribution basis','textarea')],
 async execute(env,d){const reference=ref(d.reference),owner=ref(d.owner),key=businessKey('distribution',owner,reference);uniqueFact(env,key);const day=date(d.date),sum=amount(d.amountCents);
 return {data:{reference,owner,date:day,amountCents:sum,reason:why(d.reason)},result:{changes:[cashOut('owner_distribution',owner+' · '+reference,day,sum,{businessKey:key,owner,reference})]}};}}];
