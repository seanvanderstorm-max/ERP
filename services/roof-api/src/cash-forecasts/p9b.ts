import {field,type Rule} from './model.js';
import {bands,manual,newLine,updateLines} from './lines.js';
export const actions:Rule[]=[{phase:'P9B',action:'add_manual_cash',title:'Add a dated receipt or payment',project:updateLines,
 fields:[field('label','Receipt or payment','text'),field('date','Expected cash date','date'),field('direction','Cash direction','select',['inflow','outflow']),
  field('amountCents','Amount','cents'),field('confidence','Confidence','select',bands),field('reason','Planning basis','textarea')],
 async execute(_env,d){const data=manual(d);return {data,result:{changes:[newLine({...data,category:'manual',sourceKind:'manual'})]}};}}];
