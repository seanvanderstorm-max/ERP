import type {PoolClient} from 'pg';

type PeriodTotals={firstDay:string;lastDay:string;total:number;above:number;overRecords:number};
const withShare=(period:PeriodTotals)=>({...period,percent:period.total===0?null:100*period.above/period.total});

export async function compareTargetPeriods(c:PoolClient,observations:string,args:unknown[]){
  const {rows:[data]}=await c.query<{previous:PeriodTotals;recent:PeriodTotals;both:number}>(`${observations},
    ranges AS (
      SELECT earlier,to_char(min(d)-6,'YYYY-MM-DD') AS "firstDay",max(day) AS "lastDay"
      FROM periods GROUP BY earlier
    ), counts AS (
      SELECT r.earlier,r."firstDay",r."lastDay",count(o.record_id)::int AS total,
             (count(*) FILTER (WHERE o.above))::int AS above,
             (count(DISTINCT o.record_id) FILTER (WHERE o.above))::int AS "overRecords"
      FROM ranges r LEFT JOIN observations o ON o.earlier=r.earlier GROUP BY r.earlier,r."firstDay",r."lastDay"
    ), present AS (
      SELECT record_id FROM observations WHERE above GROUP BY record_id HAVING bool_or(earlier) AND bool_or(NOT earlier)
    ) SELECT (SELECT to_jsonb(counts)-'earlier' FROM counts WHERE earlier) AS previous,
      (SELECT to_jsonb(counts)-'earlier' FROM counts WHERE NOT earlier) AS recent,
      (SELECT count(*)::int FROM present) AS both`,args);
  const previous=withShare(data!.previous),recent=withShare(data!.recent),both=data!.both;
  return {previous,recent,both,earlierOnly:previous.overRecords-both,recentOnly:recent.overRecords-both,
    changePoints:previous.percent===null||recent.percent===null?null:recent.percent-previous.percent};
}
