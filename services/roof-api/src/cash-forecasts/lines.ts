import {randomUUID} from 'node:crypto';
import {proposalHash} from '../proposals/presentation.js';
import {bad,conflict,date,exact,cents,id,pin,plus,wording,type V} from './model.js';
export const bands=['committed','expected','scenario'];
export function choice(v:unknown,values:string[]){return typeof v==='string'&&values.includes(v)?v:bad('Select an available option.');}
export function amount(v:unknown){const n=cents(v);if(n==='0')return bad('Enter a positive amount.');return n;}
export function newLine(input:V):V{return {...input,id:randomUUID()};}
export function linePin(l:V){return {id:l.id,revision:l.revision,sha256:l.sha256};}
export function selectedLine(plan:V|null,v:V,eligible?:(row:V)=>boolean):V{const p=pin(v),line=plan?.lines.find((x:V)=>x.id===p.id);
  if(!line||line.sha256!==p.sha256||line.revision!==p.revision||eligible&&!eligible(line))return conflict('Select the current eligible planned cash line.');return line;}
export function replaceLine(line:V,patch:V):V{const {revision,sha256,...rest}=line;return {...rest,...patch};}
export const why=(v:unknown)=>wording(v,1500,'the forecast basis');
export function primary(plan:V,kind:string,id:string){if(plan.lines.some((l:V)=>l.sourceKind===kind&&l.source?.id===id))return conflict('This source is already represented in the plan.');}
export function recompute(plan:V){
  if(plan.status==='pending')return;
  let opening=BigInt(plan.openingCents),scenarioOpening=opening;
  plan.overdueLines=plan.lines.filter((l:V)=>l.date<plan.startOn);
  plan.weeks=Array.from({length:13},(_,i)=>{
    const startOn=plus(plan.startOn,7*i),endOn=plus(startOn,6);
    const rows:V[]=plan.lines.filter((l:V)=>l.date<=endOn&&(i===0||l.date>=startOn));
    const sum=(direction:string,scenario=false)=>rows.filter((l:V)=>l.direction===direction&&(scenario||l.confidence!=='scenario')).reduce((v:bigint,l:V)=>v+BigInt(l.amountCents),0n);
    const inflow=sum('inflow'),outflow=sum('outflow'),ending=opening+inflow-outflow;
    const scenarioEnding=scenarioOpening+sum('inflow',true)-sum('outflow',true);
    const week={week:i+1,startOn,endOn,openingCents:String(opening),inflowCents:String(inflow),outflowCents:String(outflow),endingCents:String(ending),
      scenarioEndingCents:String(scenarioEnding)};opening=ending;scenarioOpening=scenarioEnding;return week;});
}
export function updateLines(plan:V,events:V[]){
  const active=new Map<string,V>((events[0]?.result.initialLines??[]).map((l:V)=>[l.id,l]));for(const e of events){
    for(const change of e.result.changes??[]){const old=active.get(change.id),row={...change,revision:(old?.revision??0)+1};
      active.set(change.id,{...row,sha256:proposalHash(row)});}
    for(const removed of e.result.removeIds??[])active.delete(removed);}
  plan.lines=[...active.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));recompute(plan);
}
export function manual(d:V){return {label:wording(d.label,180,'the expected receipt or payment'),date:date(d.date),direction:choice(d.direction,['inflow','outflow']),
    amountCents:amount(d.amountCents),confidence:choice(d.confidence,bands),reason:why(d.reason)};}

