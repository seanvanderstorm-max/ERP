import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {latestStart} from '../company-start/journal.js';
import {closedWeeks} from './comparison.js';
import {historyWeeks,historyWindow} from './history-window.js';
import {authorizeTarget,targetMinutes} from './time-target.js';
import {periodRecordKeys} from './period-record-keys.js';
import {weekStayKeys} from './week-stay-keys.js';
import {recordWeekStays} from './record-week-stays.js';
import {attachOrderNumbers} from './order-reference.js';

function pageCursor(value:unknown){
  if(value===undefined)return null;
  const parts=typeof value==='string'&&/^([1-9]|1[0-9]|2[0-6])_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(value);
  if(!parts)throw new ApiError('INVALID_REQUEST',400,'Choose a valid record page.');
  return {weeks:Number(parts[1]),id:parts[2]!};
}
export function periodRecords(pool:Pool,ctx:RequestContext,branch:string,key:string,q:Record<string,unknown>,recordId?:string,week?:string){
  return withScope(pool,ctx,async c=>{
    const measure=await authorizeTarget(c,ctx,branch,key);
    if(!periodRecordKeys.has(key))throw new ApiError('NOT_FOUND',404,'Period record review is unavailable for this measure.');
    const group=q.group;
    if(group!=='both'&&group!=='earlier'&&group!=='recent')throw new ApiError('INVALID_REQUEST',400,'Choose a period group.');
    const weeks=historyWeeks(q.weeks),minutes=targetMinutes(q.minutes),after=pageCursor(q.after);
    const zone:string=(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const {end,selected}=await closedWeeks(c,q.day,zone);
    const {observations,args}=historyWindow(branch,measure,end,selected,zone,weeks,minutes,true,recordId);
    const predicate={both:'before AND after',earlier:'before AND NOT after',recent:'after AND NOT before'}[group];
    const groups=`${observations}, late AS (
      SELECT *,row_number() OVER (PARTITION BY record_id ORDER BY day DESC,revision DESC) AS newest
      FROM observations WHERE above
    ), records AS (
      SELECT record_id,bool_or(earlier) AS before,bool_or(NOT earlier) AS after,
        count(DISTINCT day)::int AS "weeksOver",count(*)::int AS "lateObservations",
        count(DISTINCT day) FILTER (WHERE earlier)::int AS "earlierWeeks",
        count(DISTINCT day) FILTER (WHERE NOT earlier)::int AS "recentWeeks",
        min(day) AS "firstWeek",max(day) AS "lastWeek",max(label) FILTER (WHERE newest=1) AS label
      FROM late GROUP BY record_id
    ), members AS (SELECT * FROM records WHERE ${predicate})`;
    const meta={branch,key,day:end,zone,minutes,weeks,group};
    if(recordId&&week!==undefined){
      if(!weekStayKeys.has(key))throw new ApiError('NOT_FOUND',404,'Individual weekly observations are unavailable for this measure.');
      const evidence=await recordWeekStays(c,groups,args,week,minutes,q.afterRevision);
      return {...meta,recordId,week,kind:measure.to?'completed':'open',...evidence};
    }
    if(recordId){
      const result=await c.query(`${groups}, weekly AS (
        SELECT p.day,p.earlier,p.cutoff,count(o.record_id)::int AS total,
          count(o.record_id) FILTER (WHERE o.above)::int AS above,
          (array_agg(o.revision ORDER BY o.above DESC,o.revision DESC) FILTER (WHERE o.record_id IS NOT NULL))[1] AS revision
        FROM periods p LEFT JOIN observations o ON o.day=p.day GROUP BY p.day,p.earlier,p.cutoff
      ) SELECT day,earlier,total,above,revision,cutoff AS observed FROM weekly
        WHERE EXISTS(SELECT 1 FROM members) ORDER BY day DESC`,args);
      if(!result.rowCount)throw new ApiError('NOT_FOUND',404,'This record is outside the selected group.');
      return {...meta,recordId,items:result.rows};
    }
    const rank='$'+(args.length+1),id='$'+(args.length+2);
    const result=await c.query(`${groups}, page AS (
      SELECT record_id AS "recordId",label,"weeksOver","lateObservations","earlierWeeks","recentWeeks","firstWeek","lastWeek"
      FROM members WHERE ${id}::uuid IS NULL OR "weeksOver"<${rank}::int OR ("weeksOver"=${rank} AND record_id>${id})
      ORDER BY "weeksOver" DESC,record_id LIMIT 26
    ) SELECT count(*)::int AS total,coalesce((SELECT json_agg(page ORDER BY "weeksOver" DESC,"recordId") FROM page),'[]'::json) AS rows FROM members`,
      [...args,after?.weeks??null,after?.id??null]);
    const data=result.rows[0],items=data.rows.slice(0,25),last=items.at(-1);
    await attachOrderNumbers(c,branch,measure.source.record,items);
    return {...meta,total:data.total,items,next:data.rows.length>25?last.weeksOver+'_'+last.recordId:null};
  },true);
}
