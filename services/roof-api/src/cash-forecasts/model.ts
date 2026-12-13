import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,date,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
export {bad,date,id,wording,exact};export type {V};
export const conflict=(message:string):never=>{throw new ApiError('FORECAST_CONFLICT',409,message);};
export const corrupt=():never=>{throw new ApiError('FORECAST_INTEGRITY',503,'The retained forecast history failed verification.');};
export const table='roof_ops.cash_forecast_event';
export interface Field {key:string;label:string;type:string;choices?:string[];optional?:boolean;sourceKind?:string;sourceField?:string;optionsKey?:string;sourceKinds?:string[];categories?:string[];directions?:string[]}
export const field=(key:string,label:string,type:string,choices?:string[],optional?:boolean):Field=>({key,label,type,...(choices?{choices}:{}),...(optional?{optional}:{})});
export interface Env {c:PoolClient;ctx:RequestContext;history:V[];plan:V|null}
export interface Rule {phase:string;action:string;title:string;review?:boolean;grant?:string;creates?:boolean;forks?:boolean;sources?:import('./sources.js').Sources;readGrants?:string[];project?:(plan:V,events:V[])=>void;retained?:(env:Env,event:V)=>Promise<void>;fields:Field[];execute:(env:Env,data:V)=>Promise<{data:V;result:V}>}
export const txDay=()=>calendarDay(new Date().toISOString(),'America/Chicago');
export function plus(day:string,n:number){return new Date(Date.parse(day+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);}
export function cents(v:unknown,signed=false){if(typeof v!=='string'||!(signed?/^(?:0|-?[1-9]\d{0,15})$/:/^(?:0|[1-9]\d{0,15})$/).test(v))return bad('Enter an exact whole-cent amount.');return v;}
export function pin(v:V){exact(v,['id','revision','sha256']);if(!positive(v.revision)||!sha(v.sha256))return bad('Select a saved edition.');return {id:id(v.id),revision:v.revision,sha256:v.sha256};}
export const edition=(e:V)=>({id:e.planId,revision:e.revision,sha256:e.sha256});
export function project(events:V[]):V{
  const first=events[0]!,last=events.at(-1)!,head=first.result.parent?first:events.find(e=>e.action==='approve_opening');
  const plan:V={...edition(last),title:first.result.title,currency:'USD',startOn:first.result.startOn,status:head?'active':'pending',
    openingEvidence:first.result.openingEvidence??first.data.evidence??{kind:'new_company_zero',observation:{id:first.id,revision:1,sha256:first.sha256}},accountReference:first.result.accountReference??first.data.accountReference,openingCents:head?.result.openingCents??null,weeks:[],scenario:!!first.result.scenario,...(first.result.parent?{parent:first.result.parent}:{})};
  if(head){for(let i=0;i<13;i++)plan.weeks.push({week:i+1,startOn:plus(plan.startOn,i*7),endOn:plus(plan.startOn,i*7+6),openingCents:plan.openingCents,inflowCents:'0',outflowCents:'0',endingCents:plan.openingCents});}
  return plan;
}
