import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {latestStart} from '../company-start/journal.js';
import {startBranch} from '../company-start/service.js';
import {measures,type Measure} from './definitions.js';
import {closedWeeks,type Period} from './comparison.js';
import {cohort,retainedEvents} from './report.js';
import {timeTargetKeys} from './time-target-keys.js';
import {outcomeKeys} from './outcome-keys.js';
import {attachOrderNumbers} from './order-reference.js';

function unsigned(value:unknown,maximum:number,message:string) {
  if(typeof value!=='string'||!/^(0|[1-9]\d{0,8})$/.test(value)||Number(value)>maximum)
    throw new ApiError('INVALID_REQUEST',400,message);
  return Number(value);
}
export function targetMinutes(value:unknown){
  return unsigned(value,52560000,'Enter a target in whole minutes between 0 and 52,560,000.');
}
type Outcome = 'all'|'over'|'within';
export function targetSelection(q:Record<string,unknown>){
  const outcome=q.outcome??'over', week=q.week??'selected';
  if(outcome!=='over'&&outcome!=='within'&&outcome!=='all')throw new ApiError('INVALID_REQUEST',400,'Choose a valid observation outcome.');
  if(week!=='previous'&&week!=='selected')throw new ApiError('INVALID_REQUEST',400,'Choose the previous or selected week.');
  return {outcome:outcome as Outcome,week:week as 'previous'|'selected',minutes:targetMinutes(q.minutes),offset:unsigned(q.offset??'0',999999999,'Choose a valid result page.')};
}
export function timedTarget(branch:string,m:Measure,period:Period,minutes:number,outcome:Outcome,recordId?:string){
  const args=[branch,period.cutoff,m.from,m.to,period.start,minutes,...(m.source.kind?[m.source.kind]:[])];
  let events=retainedEvents(m);
  if(recordId){args.push(recordId);events+=' AND r.id=$'+args.length+'::uuid';}
  const sql=`${cohort(events)}, timed AS (
    SELECT *,extract(epoch FROM (coalesce(ended,$2::timestamptz)-at)) AS seconds FROM matched
  )`;
  const filter={all:'',over:'WHERE seconds>$6::bigint*60',within:'WHERE seconds<=$6::bigint*60'}[outcome];
  return {args,sql,filter};
}
export async function evaluatePeriod(c:PoolClient,branch:string,m:Measure,period:Period,minutes:number,offset:number|null,outcome:Outcome='over',recordId?:string) {
  const {args,sql,filter}=timedTarget(branch,m,period,minutes,outcome,recordId);
  const page=offset===null?"'[]'::json":`coalesce((SELECT json_agg(rows) FROM (
    SELECT record_id AS "recordId",label,revision,end_revision AS "endRevision",at AS entered,ended,
           seconds::float8 AS "elapsedSeconds",greatest(0,seconds-$6::bigint*60)::float8 AS "excessSeconds"
    FROM timed ${filter} ORDER BY seconds DESC,record_id,revision LIMIT 50 OFFSET $${args.length+1}
  ) rows),'[]'::json)`;
  if(offset!==null)args.push(offset);
  const {rows:[data]}=await c.query(`${sql} SELECT count(*)::int AS total,(count(*) FILTER (WHERE seconds>$6::bigint*60))::int AS above,
    (count(DISTINCT record_id) FILTER (WHERE seconds>$6::bigint*60))::int AS "overRecords",
    sum(greatest(seconds-$6::bigint*60,0))::float8 AS "combinedExcessSeconds",
    max(greatest(seconds-$6::bigint*60,0))::float8 AS "longestExcessSeconds",
    ${page} AS items FROM timed`,args);
  const {total,above,overRecords,combinedExcessSeconds,longestExcessSeconds,items}=data;
  return {summary:{day:period.day,cutoff:period.cutoff,total,above,overRecords,combinedExcessSeconds,longestExcessSeconds,
    within:total-above,percent:total===0?null:100*above/total},items};
}

export async function authorizeTarget(c:PoolClient,ctx:RequestContext,branch:string,key:string,write=false){
  const {now}=await startBranch(c,ctx,branch,write);
  const m=measures.find(item=>item.key===key);
  if(!m||!timeTargetKeys.has(key))throw new ApiError('NOT_FOUND',404,'Time target review is unavailable for this measure.');
  m.source.access(now);
  return m;
}
export function timeTarget(pool:Pool,ctx:RequestContext,branch:string,key:string,q:Record<string,unknown>){
  return withScope(pool,ctx,async c=>{
    const m=await authorizeTarget(c,ctx,branch,key);
    const {outcome,week,minutes,offset}=targetSelection(q);
    if(q.outcome!==undefined&&!outcomeKeys.has(key))throw new ApiError('NOT_FOUND',404,'Outcome selection is unavailable for this measure.');
    const zone:string=(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const periods=await closedWeeks(c,q.day,zone);
    const previous=await evaluatePeriod(c,branch,m,periods.previous,minutes,week==='previous'?offset:null,outcome);
    const selected=await evaluatePeriod(c,branch,m,periods.selected,minutes,week==='selected'?offset:null,outcome);
    const result=week==='previous'?previous:selected;
    await attachOrderNumbers(c,branch,m.source.record,result.items);
    const matched={all:result.summary.total,over:result.summary.above,within:result.summary.within}[outcome];
    return {branch,key,day:periods.end,zone,minutes,week,previous:previous.summary,selected:selected.summary,
      ...(q.outcome!==undefined?{outcome,matched}:{}),items:result.items,offset,next:offset+result.items.length<matched?offset+result.items.length:null};
  },true);
}
