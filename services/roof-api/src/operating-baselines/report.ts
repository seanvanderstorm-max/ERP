import type {Pool, PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {date} from '../claims/amendment-base.js';
import {latestStart} from '../company-start/journal.js';
import {permitted, startBranch} from '../company-start/service.js';
import {attachOrderNumbers} from './order-reference.js';
import {measures, type Measure} from './definitions.js';
import {comparisonKeys} from './comparison-keys.js';
import {timeTargetKeys} from './time-target-keys.js';
import {trendKeys} from './trend-keys.js';
import {periodRecordKeys} from './period-record-keys.js';
import {weekStayKeys} from './week-stay-keys.js';
import {outcomeKeys} from './outcome-keys.js';
import {recordSummaryKeys} from './record-summary-keys.js';
import {recordSearchKeys} from './record-search-keys.js';
import {recordWeekKeys} from './record-week-keys.js';
import {recordMovementKeys} from './record-movement-keys.js';
import {movementTotalKeys} from './movement-total-keys.js';

export function catalog(pool: Pool, ctx: RequestContext, branch: string) {
  return withScope(pool, ctx, async c => {
    const {now} = await startBranch(c, ctx, branch);
    const clock = await latestStart(c, branch, 'branch_clock');
    const zone: string = clock?.facts.zone ?? 'America/Chicago';
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
    return {branch, today, zone, measures: measures.filter(m => permitted(now, m.source.access)).map(({key, group, title}) => ({key, group, title, comparison:comparisonKeys.has(key),timeTarget:timeTargetKeys.has(key),targetHistory:trendKeys.has(key),periodRecords:periodRecordKeys.has(key),weekStays:weekStayKeys.has(key),outcomes:outcomeKeys.has(key),recordSummary:recordSummaryKeys.has(key),recordSearch:recordSearchKeys.has(key),recordWeeks:recordWeekKeys.has(key),recordMovement:recordMovementKeys.has(key),movementTotals:movementTotalKeys.has(key)}))};
  }, true);
}

// The relation and column names come only from the installed source registry.
export function retainedEvents(m: Measure, kindParameter=7) {
  const s = m.source;
  const snapshot = s.inspectionHistory ? 'v.after_snapshot' : 'v.snapshot';
  const revision = s.inspectionHistory ? "(v.after_snapshot->>'revision')::int" : 'v.number';
  return `SELECT r.id AS record_id, ${revision} AS revision, v.created_at AS at, v.action,
    ${snapshot}->>'state' AS state,
    coalesce(nullif(${snapshot}->>'title',''),nullif(${snapshot}#>>'{data,title}',''),r.id::text) AS label
    FROM roof_ops.${s.record} r JOIN roof_ops.${s.history} v
    ON (v.tenant_id,v.entity_id,v.${s.foreignKey})=(r.tenant_id,r.entity_id,r.id)
    WHERE r.branch_id=$1 AND v.created_at < $2::timestamptz ${s.kind ? 'AND r.kind=$'+kindParameter : ''}`;
}

export function retainedStays(events:string){
  return `WITH events AS (${events}),
    changes AS (
      SELECT *,lag(state) OVER (PARTITION BY record_id ORDER BY revision) AS prior FROM events
    ), stays AS (
      SELECT *,lead(state) OVER w AS next_state, lead(at) OVER w AS ended,
             lead(revision) OVER w AS end_revision
      FROM changes WHERE state IS DISTINCT FROM prior WINDOW w AS (PARTITION BY record_id ORDER BY revision)
    )`;
}

export function cohort(events:string){
  return `${retainedStays(events)}, matched AS (
      SELECT record_id,label,revision,end_revision,at,ended,
             extract(epoch FROM (coalesce(ended,$2::timestamptz)-at))/3600 AS hours
      FROM stays WHERE state=$3 AND (($4::text IS NULL AND ended IS NULL)
          OR (next_state=$4 AND ended >= $5::timestamptz))
    )`;
}

export async function summarize(c: PoolClient, events: string, args: unknown[]) {
  const result = await c.query(`${cohort(events)}, page AS (
      SELECT record_id AS "recordId",label,revision,end_revision AS "endRevision",at AS entered,ended,
             round(hours,3) AS hours
      FROM matched ORDER BY coalesce(ended,$2::timestamptz) DESC, at,record_id,revision LIMIT 50 OFFSET $6
    )
    SELECT count(*)::int AS count,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)::float8 AS "medianHours",
      max(hours)::float8 AS "longestHours",coalesce((SELECT json_agg(page) FROM page),'[]'::json) AS items
    FROM matched`,args);
  return result.rows[0];
}

type Focus = {recordId:string;revision:number};
async function revisions(c:PoolClient,m:Measure,args:unknown[],focus:Focus) {
  const recordParam='$'+(args.length+1);
  const revisionParam='$'+(args.length+2);
  const events=retainedEvents(m)+' AND r.id='+recordParam+'::uuid';
  const found=(await c.query(`${cohort(events)}
    SELECT m.record_id AS "recordId",m.revision,
      (SELECT json_agg(s ORDER BY s.revision) FROM (
        SELECT e.revision,e.at,e.action,e.state FROM events e
        WHERE e.record_id=m.record_id AND e.revision>=m.revision
          AND (m.end_revision IS NULL OR e.revision<=m.end_revision)
        ORDER BY e.revision LIMIT 26 OFFSET $6
      ) s) AS editions
    FROM matched m WHERE revision=${revisionParam}::int`,[...args,focus.recordId,focus.revision])).rows[0];
  if(!found)throw new ApiError('NOT_FOUND',404,'This record edition is outside the selected measure and cutoff.');
  const editions=found.editions??[];
  return {recordId:found.recordId,revision:found.revision,editions:editions.slice(0,25),next:editions.length>25?Number(args[5])+25:null};
}

export function baseline(pool: Pool, ctx: RequestContext, branch: string, key: string, q: Record<string, unknown>, focus?:Focus) {
  return withScope(pool, ctx, async c => {
    const {now} = await startBranch(c, ctx, branch);
    const m = measures.find(item => item.key === key);
    if (!m) throw new ApiError('NOT_FOUND',404,'Operating measure not found.');
    m.source.access(now);
    const zone: string = (await latestStart(c,branch,'branch_clock'))?.facts.zone ?? 'America/Chicago';
    const endDay = date(q.day);
    const observed = new Date();
    let observedAt = observed.toISOString();
    if (q.observed !== undefined) {
      if (typeof q.observed !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(q.observed)
          || !Number.isFinite(Date.parse(q.observed)) || new Date(q.observed).toISOString() !== q.observed || q.observed > observedAt)
        throw new ApiError('INVALID_REQUEST',400,'Choose a valid observation time.');
      observedAt = q.observed;
    }
    const offset = q.offset ?? '0';
    if (typeof offset !== 'string' || !/^(0|[1-9]\d{0,8})$/.test(offset)) throw new ApiError('INVALID_REQUEST',400,'Invalid report page.');
    const bounds = (await c.query(`SELECT (($1::date-6)::timestamp AT TIME ZONE $2) AS start,
      least((($1::date+1)::timestamp AT TIME ZONE $2),$3::timestamptz) AS cutoff,
      $1::date <= ($3::timestamptz AT TIME ZONE $2)::date AS available`,[endDay,zone,observedAt])).rows[0];
    if (!bounds.available) throw new ApiError('INVALID_REQUEST',400,'Choose today or an earlier branch date.');
    const args = [branch,bounds.cutoff,m.from,m.to,bounds.start,Number(offset),...(m.source.kind?[m.source.kind]:[])];
    if(focus)return revisions(c,m,args,focus);
    const data = await summarize(c,retainedEvents(m),args);
    await attachOrderNumbers(c,branch,m.source.record,data.items);
    return {key,branch,day:endDay,zone,start:bounds.start,cutoff:bounds.cutoff,observed:observedAt,
      from:m.from,to:m.to,...data,next:Number(offset)+data.items.length < data.count ? Number(offset)+data.items.length : null};
  }, true);
}
