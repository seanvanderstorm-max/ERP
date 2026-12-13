import type {Measure} from './definitions.js';
import type {Period} from './comparison.js';
import {retainedEvents,retainedStays} from './report.js';
import {ApiError} from '../domain/errors.js';

export function historyWeeks(value:unknown){
  if(value!=='4'&&value!=='8'&&value!=='13')throw new ApiError('INVALID_REQUEST',400,'Choose 4, 8 or 13 completed weeks.');
  return Number(value);
}

export function historyWindow(branch:string,measure:Measure,end:string,selected:Period,zone:string,weeks:number,minutes:number,paired:boolean,recordId?:string){
  const args=[branch,selected.cutoff,measure.from,measure.to,end,zone,weeks,minutes,...(measure.source.kind?[measure.source.kind]:[])];
  let events=retainedEvents(measure,9);
  if(recordId){args.push(recordId);events+=' AND r.id=$'+args.length+'::uuid';}
  // An exit exactly at cutoff belongs to the next period. The stay is still open as of this cutoff.
  const observations=`${retainedStays(events)},
    periods AS (
      SELECT d,earlier,to_char(d,'YYYY-MM-DD') AS day,((d-6)::timestamp AT TIME ZONE $6) AS start,
             ((d+1)::timestamp AT TIME ZONE $6) AS cutoff
      FROM (SELECT $5::date-n*7 AS d,n>=$7::int AS earlier FROM generate_series(0,$7::int*${paired?2:1}-1) n) dates
    ), observations AS (
      SELECT p.day,p.cutoff,p.earlier,s.record_id,s.label,s.revision,s.at AS entered,
        CASE WHEN $4::text IS NULL THEN p.cutoff ELSE s.ended END AS measured_until,
        CASE WHEN $4::text IS NOT NULL THEN s.end_revision END AS closing_revision,
        extract(epoch FROM ((CASE WHEN $4::text IS NULL THEN p.cutoff ELSE s.ended END)-s.at))>$8::bigint*60 AS above
      FROM periods p JOIN stays s ON s.state=$3 AND s.at<p.cutoff AND (
        ($4::text IS NULL AND (s.ended IS NULL OR s.ended>=p.cutoff)) OR
        (s.next_state=$4 AND s.ended>=p.start AND s.ended<p.cutoff))
    )`;
  return {observations,args};
}
