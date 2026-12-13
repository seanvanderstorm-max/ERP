import {bad,code,conflict,exact,integer,note,rule,type Rule,type V} from './model.js';
import {dimensions,editable} from './dimensions.js';
import {lineByCode,spread} from './plan-lines.js';
const compareKey=(a:string|null,b:string|null)=>a===b?0:(a??'')<(b??'')?-1:1;
export const actions:Rule[]=[rule('P9BQ',(env,d)=>{
  editable(env);const source=lineByCode(env,d.lineRef,['recurring_overhead']);
  if(!env.book.pools.some((p:V)=>p.line===source.code))return conflict('Designate the shared overhead pool first.');
  if(!Array.isArray(d.allocations)||!d.allocations.length)return bad('Enter at least one allocation destination.');
  const seen=new Set<string>(),allocations=d.allocations.map((row:V)=>{
    exact(row,['branch','department','weightBps'],['weightBps']);const dimension=dimensions(env,row),key=JSON.stringify(dimension);
    if(!dimension.branch&&!dimension.department||seen.has(key))return bad('Each split needs its own registered branch or department.');
    seen.add(key);return {...dimension,weightBps:integer(row.weightBps,1,10000)};
  }).sort((a:V,b:V)=>compareKey(a.branch,b.branch)||compareKey(a.department,b.department));
  const weights=allocations.map((a:V)=>a.weightBps);if(weights.reduce((a:number,b:number)=>a+b,0)!==10000)return bad('Allocation weights must tie to 100 percent.');
  const byMonth=source.monthlyCents.map((v:string)=>spread(v,weights));
  const pool={line:source.code,allocations:allocations.map((a:V,i:number)=>({...a,monthlyCents:byMonth.map((parts:string[])=>parts[i])}))};
  return {data:{lineRef:source.code,allocations,reason:note(d.reason)},result:{pool}};
})];
