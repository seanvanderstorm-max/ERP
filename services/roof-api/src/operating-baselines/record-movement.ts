import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {latestStart} from '../company-start/journal.js';
import {closedWeeks,type Period} from './comparison.js';
import type {Measure} from './definitions.js';
import {authorizeTarget,targetSelection,timedTarget} from './time-target.js';
import {recordMovementKeys} from './record-movement-keys.js';
import {movementTotalKeys} from './movement-total-keys.js';
import {attachOrderNumbers} from './order-reference.js';
import {pilotAccess} from '../company-start/pilot-decisions.js';
import {savedWorksheetKeys} from './saved-worksheet-keys.js';
import {recordSearchTerm,matchingRecords} from './record-matching.js';
import {remainderKeys} from './remainder-keys.js';
import {contributorSubtotalKeys} from './contributor-subtotal-keys.js';
import {contributorSearchKeys} from './contributor-search-keys.js';
import {worksheetTraceKeys} from './worksheet-trace-keys.js';
import {worksheetKeys} from './worksheet-keys.js';
import {movementGroups as groups,worksheet} from './worksheet.js';

// Each week uses the same observation rules as the individual record comparison.
function weekTotals(branch:string,measure:Measure,period:Period,minutes:number,precedingParams:number){
  const {sql,args}=timedTarget(branch,measure,period,minutes,'all');
  const totals=`${sql} SELECT record_id,(array_agg(label ORDER BY revision DESC))[1] AS label,
    count(*)::int AS visits,sum(greatest(0,seconds-$6::bigint*60)) AS excess FROM timed GROUP BY record_id`;
  return {args,sql:totals.replace(/\$(\d+)/g,(_,n)=>'$'+(Number(n)+precedingParams))};
}

type Figures={n:number,previousVisits:number|null,selectedVisits:number|null,previousExcess:number|null,selectedExcess:number|null,contribution:number};

function outsideSearch(group:Figures|undefined,matched:Figures):Figures {
  const previousVisits=(group?.previousVisits??0)-(matched.previousVisits??0);
  const selectedVisits=(group?.selectedVisits??0)-(matched.selectedVisits??0);
  const previousExcess=previousVisits?(group?.previousExcess??0)-(matched.previousExcess??0):null;
  const selectedExcess=selectedVisits?(group?.selectedExcess??0)-(matched.selectedExcess??0):null;
  return {n:(group?.n??0)-matched.n,previousVisits:previousVisits||null,selectedVisits:selectedVisits||null,
    previousExcess,selectedExcess,contribution:(selectedExcess??0)-(previousExcess??0)};
}

async function loadMovement(c:PoolClient,ctx:RequestContext,branch:string,key:string,q:Record<string,unknown>){
    const measure=await authorizeTarget(c,ctx,branch,key);
    if(!recordMovementKeys.has(key))throw new ApiError('NOT_FOUND',404,'Record movement is unavailable for this measure.');
    const includeTotals=q.totals!==undefined;
    if(includeTotals&&!movementTotalKeys.has(key))throw new ApiError('NOT_FOUND',404,'Movement totals are unavailable for this measure.');
    if(includeTotals&&q.totals!=='1')throw new ApiError('INVALID_REQUEST',400,'Use totals=1 to reconcile the weekly totals.');
    const group=groups.find(value=>value===q.group);
    if(!group)throw new ApiError('INVALID_REQUEST',400,'Choose a record movement group.');
    const {offset,minutes}=targetSelection(q);
    const zone:string=(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const periods=await closedWeeks(c,q.day,zone);
    const prior=weekTotals(branch,measure,periods.previous,minutes,0);
    const current=weekTotals(branch,measure,periods.selected,minutes,prior.args.length);
    const args=[...prior.args,...current.args,group];
    const groupParam='$'+args.length;
    const search=recordSearchTerm(q.search);
    const matching=matchingRecords('contributors',measure.source.record,search,args);
    const offsetParam='$'+args.push(offset);
    const order='coalesce(abs(change),"selectedExcess","previousExcess") DESC,"recordId"';
    const amounts=includeTotals?`,sum("previousVisits")::int AS "previousVisits",sum("selectedVisits")::int AS "selectedVisits",
        sum("previousExcess") AS "previousExcess",sum("selectedExcess") AS "selectedExcess",
        coalesce(sum("selectedExcess"),0)-coalesce(sum("previousExcess"),0) AS contribution`:'';
    const subtotalEnabled=Boolean(search && q.worksheetSha256 && contributorSubtotalKeys.has(key));
    let matchSummary='';
    if(subtotalEnabled){
      matchSummary=`(SELECT to_jsonb(subtotal) FROM (SELECT count(*)::int AS n ${amounts} FROM matched_records) subtotal) AS "matchedSubtotal",`;
    }else if(search){
      matchSummary='(SELECT count(*)::int FROM matched_records) AS matches,';
    }
    const result=await c.query(`WITH prior AS (${prior.sql}),current_week AS (${current.sql}),
      movement AS (SELECT record_id AS "recordId",coalesce(b.label,a.label) AS label,
        a.visits AS "previousVisits",b.visits AS "selectedVisits",a.excess AS "previousExcess",
        b.excess AS "selectedExcess",b.excess-a.excess AS change,
        CASE WHEN a.record_id IS NULL THEN 'selected_only' WHEN b.record_id IS NULL THEN 'previous_only'
          WHEN b.excess>a.excess THEN 'increased' WHEN b.excess<a.excess THEN 'decreased' ELSE 'unchanged' END AS category
        FROM prior a FULL JOIN current_week b USING(record_id)),
      counts AS (SELECT category,count(*)::int AS n ${amounts} FROM movement
        GROUP BY ${includeTotals?'GROUPING SETS ((category),())':'category'}),
      contributors AS (SELECT * FROM movement WHERE category=${groupParam}),
      matched_records AS (${matching}),
      page AS (SELECT * FROM matched_records ORDER BY ${order} LIMIT 50 OFFSET ${offsetParam})
      SELECT coalesce((SELECT json_object_agg(category,n) FROM counts WHERE category IS NOT NULL),'{}'::json) AS counts,
        ${includeTotals?"(SELECT json_object_agg(coalesce(category,'all'),to_jsonb(counts)-'category') FROM counts) AS reconciliation,":''}
        ${matchSummary}
        coalesce((SELECT json_agg(page ORDER BY ${order}) FROM page),'[]'::json) AS items`,args);
    const {items,counts,matchedSubtotal}=result.rows[0];
    const totals=Object.fromEntries(groups.map(k=>[k,counts[k]??0]));
    const matches=search?(matchedSubtotal?.n??result.rows[0].matches):totals[group];
    await attachOrderNumbers(c,branch,measure.source.record,items);
    return {key,branch,day:periods.end,zone,minutes,group,offset,previousDay:periods.previous.day,counts:totals,items,
      ...(includeTotals?{reconciliation:result.rows[0].reconciliation}:{}),
      ...(subtotalEnabled?{matchedSubtotal}:{}),
      ...(subtotalEnabled&&remainderKeys.has(key)?{outsideSearch:outsideSearch(result.rows[0].reconciliation[group],matchedSubtotal)}:{}),
      ...(q.search===undefined?{}:{search,matches}),
      next:offset+items.length<matches?offset+items.length:null};
}

export function recordMovement(pool:Pool,ctx:RequestContext,branch:string,key:string,q:Record<string,unknown>){
  return withScope(pool,ctx,async c=>{
    const proof=q.worksheetSha256;
    if(q.search!==undefined&&proof===undefined)throw new ApiError('INVALID_REQUEST',400,'Open a checked worksheet before searching its contributors.');
    if(proof!==undefined){
      await pilotAccess(c,ctx,branch,'finance:export');
      if(!worksheetTraceKeys.has(key))throw new ApiError('NOT_FOUND',404,'Worksheet record tracing is unavailable for this measure.');
      if(q.search!==undefined&&!contributorSearchKeys.has(key))throw new ApiError('NOT_FOUND',404,'Contributor search is unavailable for this measure.');
      if(typeof proof!=='string'||!/^[0-9a-f]{64}$/.test(proof))
        throw new ApiError('INVALID_REQUEST',400,'Select records from a checked worksheet.');
    }
    const review=await loadMovement(c,ctx,branch,key,proof===undefined?q:{...q,totals:'1'});
    if(!review.reconciliation||!worksheetKeys.has(key))return review;
    try{if(proof===undefined)await pilotAccess(c,ctx,branch,'finance:export');}
    catch(e){if(e instanceof ApiError&&e.status===403)return review;throw e;}
    const {filename,sha256}=worksheet(review,ctx.entityId);
    if(proof!==undefined&&proof!==sha256)
      throw new ApiError('WORKSHEET_CHANGED',409,'The current totals have changed. Reopen the reconciliation and check the worksheet again.');
    return {...review,worksheet:{filename,sha256,...(savedWorksheetKeys.has(key)?{canCompare:true}:{}),
      ...(worksheetTraceKeys.has(key)?{canTrace:true}:{}),...(contributorSearchKeys.has(key)?{canSearch:true}:{}),
      ...(contributorSubtotalKeys.has(key)?{canSubtotal:true}:{})}};
  },true);
}

export function movementWorksheet(pool:Pool,ctx:RequestContext,branch:string,key:string,day:unknown,minutes:unknown,sha256:unknown){
  return withScope(pool,ctx,async c=>{
    await pilotAccess(c,ctx,branch,'finance:export');
    if(!worksheetKeys.has(key))throw new ApiError('NOT_FOUND',404,'This measure has no reconciliation worksheet.');
    if(typeof sha256!=='string'||!/^[0-9a-f]{64}$/.test(sha256))throw new ApiError('INVALID_REQUEST',400,'Choose the worksheet from the current reconciliation.');
    const review=await loadMovement(c,ctx,branch,key,{day,minutes,group:'increased',totals:'1'});
    const file=worksheet(review,ctx.entityId);
    if(file.sha256!==sha256)throw new ApiError('WORKSHEET_CHANGED',409,'The totals changed. Reopen the weekly reconciliation before downloading.');
    return file;
  },true);
}
