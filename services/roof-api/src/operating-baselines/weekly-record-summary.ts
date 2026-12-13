import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {latestStart} from '../company-start/journal.js';
import {closedWeeks} from './comparison.js';
import {authorizeTarget,evaluatePeriod,targetSelection,timedTarget} from './time-target.js';
import {recordSummaryKeys} from './record-summary-keys.js';
import {attachOrderNumbers} from './order-reference.js';
import {recordSearchTerm,matchingRecords} from './record-matching.js';
import {recordSearchKeys} from './record-search-keys.js';

export function weeklyRecordSummary(pool:Pool,ctx:RequestContext,branch:string,key:string,q:Record<string,unknown>,recordId?:string){
  return withScope(pool,ctx,async c=>{
    const measure=await authorizeTarget(c,ctx,branch,key);
    if(!recordSummaryKeys.has(key))throw new ApiError('NOT_FOUND',404,'Weekly record summaries are unavailable for this measure.');
    if(q.search!==undefined&&!recordSearchKeys.has(key))throw new ApiError('NOT_FOUND',404,'Record search is unavailable for this measure.');
    const search=recordSearchTerm(q.search);
    const {week,outcome,minutes,offset}=targetSelection(q);
    const zone:string=(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const periods=await closedWeeks(c,q.day,zone),period=periods[week];
    const meta={key,branch,day:periods.end,week,outcome,minutes,offset,zone,ending:period.day,cutoff:period.cutoff};
    if(recordId){
      const {items,summary}=await evaluatePeriod(c,branch,measure,period,minutes,offset,outcome,recordId);
      const visits={all:summary.total,within:summary.within,over:summary.above}[outcome];
      if(!visits)throw new ApiError('NOT_FOUND',404,'This record has no observations in the selected outcome.');
      await attachOrderNumbers(c,branch,measure.source.record,items);
      return {...meta,recordId,visits,items,next:offset+items.length<visits?offset+items.length:null};
    }
    const {args,sql,filter}=timedTarget(branch,measure,period,minutes,outcome);
    const matching=matchingRecords('grouped',measure.source.record,search,args);
    args.push(offset);
    const order='"excessSeconds" DESC,"longestSeconds" DESC,"recordId"';
    const result=await c.query(`${sql}, grouped AS (
      SELECT record_id AS "recordId",(array_agg(label ORDER BY revision DESC))[1] AS label,
        count(*)::int AS visits,count(*) FILTER (WHERE seconds>$6::bigint*60)::int AS over,
        sum(greatest(0,seconds-$6::bigint*60)) AS "excessSeconds",max(seconds) AS "longestSeconds"
      FROM timed ${filter} GROUP BY record_id
    ), matching AS (${matching}), page AS (SELECT * FROM matching ORDER BY ${order} LIMIT 50 OFFSET $${args.length})
    SELECT count(*)::int AS records,coalesce(sum(visits),0)::int AS visits,
      ${search?'(SELECT coalesce(sum(visits),0)::int FROM grouped)':'coalesce(sum(visits),0)::int'} AS "selectionVisits",
      coalesce((SELECT json_agg(page ORDER BY ${order}) FROM page),'[]'::json) AS items FROM matching`,args);
    const {items,records,visits,selectionVisits}=result.rows[0];
    await attachOrderNumbers(c,branch,measure.source.record,items);
    return {...meta,records,visits,items,...(q.search===undefined?{}:{search,selectionVisits}),next:offset+items.length<records?offset+items.length:null};
  },true);
}
