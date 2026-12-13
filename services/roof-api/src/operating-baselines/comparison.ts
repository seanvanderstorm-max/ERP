import type {Pool, PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {date} from '../claims/amendment-base.js';
import {latestStart} from '../company-start/journal.js';
import {startBranch} from '../company-start/service.js';
import {measures, type Measure} from './definitions.js';
import {cohort, retainedEvents} from './report.js';
import {comparisonKeys} from './comparison-keys.js';

export type Period = {day:string; start:Date; cutoff:Date};
export async function closedWeeks(c:PoolClient, day:unknown, zone:string) {
  const end=date(day);
  const bounds=await c.query<Period & {closed:boolean}>(`SELECT to_char(d,'YYYY-MM-DD') AS day,
    ((d-6)::timestamp AT TIME ZONE $2) AS start, ((d+1)::timestamp AT TIME ZONE $2) AS cutoff,
    d < (CURRENT_TIMESTAMP AT TIME ZONE $2)::date AS closed
    FROM (VALUES ($1::date),($1::date-7)) AS weeks(d) ORDER BY d`,[end,zone]);
  if(!bounds.rows[1]!.closed) throw new ApiError('INVALID_REQUEST',400,'Choose a completed branch day to compare full weeks.');
  return {end,previous:bounds.rows[0]!,selected:bounds.rows[1]!};
}
type Metrics = {count:number; records:number; continuingStays:number; medianHours:number|null; longestHours:number|null};
async function periodMetrics(c:PoolClient, branch:string, m:Measure, period:Period) {
  const args = [branch,period.cutoff,m.from,m.to,period.start,...(m.source.kind?[m.source.kind]:[])];
  const result = await c.query<Metrics>(`${cohort(retainedEvents(m,6))}
    SELECT count(*)::int AS count, count(DISTINCT record_id)::int AS records,
           (count(*) FILTER (WHERE $4::text IS NULL AND at < $5::timestamptz))::int AS "continuingStays",
           percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::float8 AS "medianHours",
           max(hours)::float8 AS "longestHours" FROM matched`,args);
  const metrics=result.rows[0]!;
  return {day:period.day,start:period.start,cutoff:period.cutoff,...metrics,repeatStays:metrics.count-metrics.records};
}

export function compareWeeks(pool:Pool,ctx:RequestContext,branch:string,key:string,day:unknown) {
  return withScope(pool,ctx,async c=>{
    const {now}=await startBranch(c,ctx,branch);
    const m=measures.find(item=>item.key===key);
    if (!m || !comparisonKeys.has(key)) throw new ApiError('NOT_FOUND',404,'Weekly comparison is unavailable for this measure.');
    m.source.access(now);
    const zone:string=(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const {end,...windows}=await closedWeeks(c,day,zone);
    const previous=await periodMetrics(c,branch,m,windows.previous);
    const selected=await periodMetrics(c,branch,m,windows.selected);
    // A stay spanning both cutoffs retains its original entry revision.
    // A record that leaves and returns ends one stay and starts another.
    const movement=m.to?null:{
      carried:selected.continuingStays,
      entered:selected.count-selected.continuingStays,
      ended:previous.count-selected.continuingStays
    };
    const diff=(a:number|null,b:number|null)=>a===null||b===null?null:a-b;
    return {branch,key,zone,day:end,from:m.from,to:m.to,previous,selected,movement,
      change:{count:selected.count-previous.count,
        percent:previous.count===0?null:100*(selected.count-previous.count)/previous.count,
        medianHours:diff(selected.medianHours,previous.medianHours),longestHours:diff(selected.longestHours,previous.longestHours)}};
  },true);
}
