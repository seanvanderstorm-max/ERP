import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {latestStart} from '../company-start/journal.js';
import {closedWeeks} from './comparison.js';
import {authorizeTarget,evaluatePeriod,targetMinutes} from './time-target.js';
import {recordWeekKeys} from './record-week-keys.js';

export function compareRecordWeeks(pool:Pool,ctx:RequestContext,branch:string,key:string,recordId:string,day:unknown,target:unknown){
  return withScope(pool,ctx,async c=>{
    const measure=await authorizeTarget(c,ctx,branch,key);
    if(!recordWeekKeys.has(key))throw new ApiError('NOT_FOUND',404,'Record week comparisons are unavailable for this measure.');
    const minutes=targetMinutes(target);
    const zone:string=(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const periods=await closedWeeks(c,day,zone);
    const {summary:previous}=await evaluatePeriod(c,branch,measure,periods.previous,minutes,null,'all',recordId);
    const {summary:selected}=await evaluatePeriod(c,branch,measure,periods.selected,minutes,null,'all',recordId);
    if(!previous.total&&!selected.total)throw new ApiError('NOT_FOUND',404,'No observations for this record in either week.');
    const excessChangeSeconds=previous.total&&selected.total?selected.combinedExcessSeconds-previous.combinedExcessSeconds:null;
    return {branch,key,recordId,minutes,zone,day:periods.end,previous,selected,excessChangeSeconds};
  },true);
}
