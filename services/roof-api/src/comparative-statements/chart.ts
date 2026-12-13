import {proposalHash} from '../proposals/presentation.js';
import {conflict,type Env,type V} from './model.js';
export const balanceClass=(c:string)=>['asset','liability','equity'].includes(c);
export function comparedRows(env:Env){
  const {priorClose:prior,currentClose:current}=env.book;
  if(!prior||!current)return conflict('Attach both sealed monthly closes first.');
  const priorRows=new Map<string,V>(prior.rows.map((r:V)=>[r.code,r]));
  const currentRows=new Map<string,V>(current.rows.map((r:V)=>[r.code,r]));
  const mapped=new Map<string,string>(env.history.filter(e=>e.action==='map_renamed_account').map(e=>[e.data.priorCode,e.data.currentCode]));
  const used=new Set<string>(),rows:V[]=[];
  function add(p?:V,c?:V){
    const account=(c??p)!,a=p?.amountCents??'0',b=c?.amountCents??'0';
    rows.push({code:account.code,label:account.label,classification:account.classification,priorCode:p?.code??null,currentCode:c?.code??null,
      priorCents:a,currentCents:b,changeCents:String(BigInt(b)-BigInt(a)),
      status:!p?'new':!c?'discontinued':p.code!==c.code?'renamed':'continuing',classificationConflict:!!(p&&c&&p.classification!==c.classification)});
  }
  for(const p of priorRows.values()){
    const c=currentRows.get(mapped.get(p.code)??p.code);if(c)used.add(c.code);add(p,c);
  }
  for(const c of currentRows.values())if(!used.has(c.code))add(undefined,c);
  rows.sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:0);
  return {rows,chartSha256:proposalHash(rows)};
}
export function verifiedChart(env:Env){
  const chart=comparedRows(env);
  if(env.book.chartValidation!==chart.chartSha256)return conflict('Validate the current chart classifications first.');
  return chart;
}
