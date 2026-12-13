import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {startBranch} from './service.js';
import {productionAccess} from '../production/service.js';
import {latestStart} from './journal.js';
import {ApiError} from '../domain/errors.js';
import {accountingCutoff} from '../wip/policy-assignments.js';
import {plus,type V} from '../cash-forecasts/model.js';
function midnight(day:string,zone:string){
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
 const noon=Date.parse(day+'T12:00:00Z');let lo=noon-36*3600000,hi=noon+36*3600000;
 while(hi-lo>1){const mid=Math.floor((hi+lo)/2);if(date.format(mid)<day)lo=mid;else hi=mid;}return hi;
}
export function crewDay(crew:V,plans:V[],start:number,end:number){
 const points=new Map<number,number>();
 function span(i:V,units:number){const a=Math.max(start,Date.parse(i.start)),b=Math.min(end,Date.parse(i.end));if(a>=b)return;
 points.set(a,(points.get(a)??0)+units);points.set(b,(points.get(b)??0)-units);}
 for(const i of crew.availability)span(i,crew.capacity);
 for(const p of plans)for(const i of p.intervals)span(i,-p.capacity);
 let last=start,free=0,total=0,over=0;for(const [t,delta] of [...points].sort(([a],[b])=>a-b)){total+=Math.max(0,free)*(t-last);over+=Math.max(0,-free)*(t-last);free+=delta;last=t;}
 return {availableCapacityMinutes:Math.floor(total/60000),overbookedCapacityMinutes:Math.floor(over/60000)};
}
export async function firstCrewWeek(pool:Pool,ctx:RequestContext,branchId:string,week:string){
 week=accountingCutoff(week);if(new Date(week+'T12:00Z').getUTCDay()!==1)throw new ApiError('INVALID_REQUEST',400,'Choose the Monday of the operating week.');
 return withScope(pool,ctx,async c=>{const {now}=await startBranch(c,ctx,branchId);productionAccess(now);
 const clock=await latestStart(c,branchId,'branch_clock'),zone=clock?.facts.zone??'America/Chicago';
 const crews=(await c.query("SELECT id,data FROM roof_ops.production_record WHERE branch_id=$1 AND kind='crew' AND state='active' ORDER BY id",[branchId])).rows;
 const plans=(await c.query("SELECT v.snapshot->'data' AS data FROM roof_ops.production_record r JOIN roof_ops.production_version v ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision) WHERE r.branch_id=$1 AND r.kind='plan' AND v.snapshot->>'state'='approved'",[branchId])).rows.map(r=>r.data);
 const days=Array.from({length:7},(_,i)=>{const day=plus(week,i),start=midnight(day,zone),end=midnight(plus(day,1),zone);
 const coverage=crews.map(r=>({id:r.id,name:r.data.name,...crewDay(r.data,plans.filter(p=>p.crewId===r.id),start,end)}));return {day,coverage,freeMinutes:coverage.reduce((n,r)=>n+r.availableCapacityMinutes,0)};});
 return {zone,confirmed:!!clock,days,financialEffect:'none'};
 },true);
}