import type {PoolClient} from 'pg';
import {ApiError} from '../domain/errors.js';
import {date} from '../claims/amendment-base.js';

export async function recordWeekStays(c:PoolClient,groups:string,args:unknown[],week:string,minutes:number,after:unknown){
  date(week);
  if(after!==undefined&&(typeof after!=='string'||!/^\d{1,10}$/.test(after)||String(Number(after))!==after||Number(after)<1||Number(after)>2147483647))
    throw new ApiError('INVALID_REQUEST',400,'Choose a valid observation page.');
  const day='$'+(args.length+1),cursor='$'+(args.length+2);
  const sql=`${groups}, evidence AS (
    SELECT revision,closing_revision AS "closingRevision",entered,measured_until AS "measuredUntil",above,
      extract(epoch FROM (measured_until-entered))::float8 AS "elapsedSeconds"
    FROM observations WHERE day=${day}
  ), page AS (SELECT * FROM evidence WHERE revision>${cursor}::int ORDER BY revision LIMIT 26)
  SELECT EXISTS(SELECT 1 FROM members) AS member,
    (SELECT cutoff FROM periods WHERE day=${day}) AS observed,
    count(*)::int AS total,count(*) FILTER (WHERE above)::int AS above,
    coalesce((SELECT json_agg(page ORDER BY revision) FROM page),'[]'::json) AS rows FROM evidence`;
  const row=(await c.query(sql,[...args,week,Number(after??0)])).rows[0];
  if(!row.observed)throw new ApiError('INVALID_REQUEST',400,'Choose a week ending in the selected comparison.');
  if(!row.member)throw new ApiError('NOT_FOUND',404,'This record is outside the selected group.');
  const items=row.rows.slice(0,25).map((item:{elapsedSeconds:number})=>({...item,excessSeconds:Math.max(0,item.elapsedSeconds-minutes*60)}));
  return {observed:row.observed,total:row.total,above:row.above,items,next:row.rows.length>25?row.rows[24].revision:null};
}
