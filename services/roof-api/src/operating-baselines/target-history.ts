import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {latestStart} from '../company-start/journal.js';
import {closedWeeks} from './comparison.js';
import {authorizeTarget,targetMinutes} from './time-target.js';
import {historyWeeks,historyWindow} from './history-window.js';
import {trendKeys} from './trend-keys.js';
import {attachOrderNumbers} from './order-reference.js';
import {compareTargetPeriods} from './period-comparison.js';

type Week = {day:string;total:number;above:number;overRecords:number};
export function targetHistory(pool:Pool,ctx:RequestContext,branch:string,key:string,q:Record<string,unknown>,view:'summary'|'recurring'|'periods'='summary'){
  return withScope(pool,ctx,async c=>{
    const measure=await authorizeTarget(c,ctx,branch,key);
    if(!trendKeys.has(key))throw new ApiError('NOT_FOUND',404,'Target history is unavailable for this measure.');
    const weeks=historyWeeks(q.weeks),minutes=targetMinutes(q.minutes);
    const zone:string=(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const {end,selected}=await closedWeeks(c,q.day,zone);
    const {observations,args}=historyWindow(branch,measure,end,selected,zone,weeks,minutes,view==='periods');
    if(view==='periods'){
      const comparison=await compareTargetPeriods(c,observations,args);
      return {branch,key,day:end,zone,weeks,minutes,...comparison};
    }
    if(view==='recurring'){
      const raw=q.offset??'0';
      if(typeof raw!=='string'||!/^(0|[1-9]\d{0,8})$/.test(raw))throw new ApiError('INVALID_REQUEST',400,'Choose a valid recurring records page.');
      const offset=Number(raw);
      const offsetParameter='$'+(args.length+1);
      const {rows:[page]}=await c.query(`${observations}, flagged AS (
        SELECT *,row_number() OVER (PARTITION BY record_id ORDER BY day DESC,revision DESC) AS latest
        FROM observations WHERE above
      ), repeated AS (
        SELECT record_id AS "recordId",count(DISTINCT day)::int AS "weeksOver",count(*)::int AS "observationsOver",
               min(day) AS "firstWeek",max(day) AS "lastWeek",
               max(label) FILTER (WHERE latest=1) AS label,
               max(revision) FILTER (WHERE latest=1) AS revision,
               to_char((max(cutoff) FILTER (WHERE latest=1)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS observed
        FROM flagged GROUP BY record_id HAVING count(DISTINCT day)>=2
      ), page AS (
        SELECT * FROM repeated ORDER BY "weeksOver" DESC,"observationsOver" DESC,"recordId"
        LIMIT 25 OFFSET ${offsetParameter}
      ) SELECT count(*)::int AS total,coalesce((SELECT json_agg(page ORDER BY "weeksOver" DESC,"observationsOver" DESC,"recordId") FROM page),'[]'::json) AS items FROM repeated`,[...args,offset]);
      await attachOrderNumbers(c,branch,measure.source.record,page.items);
      return {branch,key,day:end,zone,weeks,minutes,offset,total:page.total,items:page.items,
        next:offset+page.items.length<page.total?offset+page.items.length:null};
    }
    const {rows:[data]}=await c.query<{items:Week[];distinctRecordsOver:number}>(`${observations}, weekly AS (
        SELECT p.day,count(o.record_id)::int AS total,(count(*) FILTER (WHERE o.above))::int AS above,
               (count(DISTINCT o.record_id) FILTER (WHERE o.above))::int AS "overRecords"
        FROM periods p LEFT JOIN observations o ON p.day=o.day GROUP BY p.day
      ) SELECT json_agg(weekly ORDER BY day) AS items,
        (SELECT count(DISTINCT record_id)::int FROM observations WHERE above) AS "distinctRecordsOver" FROM weekly`,args);
    const items=data!.items;
    const total=items.reduce((n,w)=>n+w.total,0),above=items.reduce((n,w)=>n+w.above,0);
    return {branch,key,day:end,zone,weeks,minutes,kind:measure.to?'completed':'open',items,
      total,above,distinctRecordsOver:data!.distinctRecordsOver,percent:total===0?null:100*above/total};
  },true);
}
