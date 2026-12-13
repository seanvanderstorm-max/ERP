import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {authorizeTarget,evaluatePeriod} from './time-target.js';
import {permitted,startBranch} from '../company-start/service.js';
import {measures} from './definitions.js';
import {timeTargetKeys} from './time-target-keys.js';
import {trendKeys} from './trend-keys.js';
import {historyWeeks,historyWindow} from './history-window.js';
import {compareTargetPeriods} from './period-comparison.js';
import {closedWeeks} from './comparison.js';
import {latestStart} from '../company-start/journal.js';

type Preference={minutes:number|null;revision:number};
const table='roof_ops.personal_time_target';
const own='tenant_id=$1 AND entity_id=$2 AND member_id=$3 AND branch_id=$4 AND measure_key=$5';
const conflict=()=>new ApiError('PERSONAL_TARGET_CHANGED',409,'Your saved target changed. Review the latest value before saving again.');

export function savedTargets(pool:Pool,ctx:RequestContext,branch:string,after:unknown,day?:unknown,span?:unknown){
  return withScope(pool,ctx,async c=>{
    const {now}=await startBranch(c,ctx,branch);
    if(after!==undefined&&(typeof after!=='string'||!/^[a-z0-9_-]{1,120}$/.test(after)))
      throw new ApiError('INVALID_REQUEST',400,'Choose a valid saved target page.');
    const weeks=span===undefined?null:historyWeeks(span);
    if(weeks&&day===undefined)throw new ApiError('INVALID_REQUEST',400,'Select a completed day for saved history.');
    const visible=measures.filter(m=>timeTargetKeys.has(m.key)&&(!weeks||trendKeys.has(m.key))&&permitted(now,m.source.access));
    const byKey=new Map(visible.map(m=>[m.key,m]));
    const zone:string=day===undefined?'America/Chicago':(await latestStart(c,branch,'branch_clock'))?.facts.zone??'America/Chicago';
    const periods=day===undefined?null:await closedWeeks(c,day,zone);
    const size=periods?5:25;
    await c.query("SELECT set_config('app.time_target_member',$1,true)",[ctx.subject]);
    const rows=(await c.query<Preference & {key:string}>(
      'SELECT measure_key AS key,minutes,revision FROM '+table+
      ' WHERE tenant_id=$1 AND entity_id=$2 AND member_id=$3 AND branch_id=$4 AND minutes IS NOT NULL'+
      ' AND measure_key=ANY($5::text[]) AND ($6::text IS NULL OR measure_key>$6) ORDER BY measure_key LIMIT $7',
      [ctx.tenantId,ctx.entityId,ctx.subject,branch,[...byKey.keys()],after??null,size+1])).rows;
    const items=[];
    for(const r of rows.slice(0,size)){
      const m=byKey.get(r.key)!;
      const item={...r,title:m.title,group:m.group};
      if(weeks&&periods){
        const {observations,args}=historyWindow(branch,m,periods.end,periods.selected,zone,weeks,r.minutes!,true);
        const summary=await compareTargetPeriods(c,observations,args);
        items.push({...item,previous:summary.previous,selected:summary.recent});
      }else if(periods){
        const previous=(await evaluatePeriod(c,branch,m,periods.previous,r.minutes!,null)).summary;
        const selected=(await evaluatePeriod(c,branch,m,periods.selected,r.minutes!,null)).summary;
        items.push({...item,previous,selected});
      }else items.push(item);
    }
    return {branch,items,next:rows.length>size?items.at(-1)!.key:null,...(periods?{day:periods.end,...(weeks?{weeks}:{previousDay:periods.previous.day})}:{})};
  },true);
}

export function personalTarget(pool:Pool,ctx:RequestContext,branch:string,key:string,command?:Record<string,unknown>){
  return withScope(pool,ctx,async c=>{
    await authorizeTarget(c,ctx,branch,key,command!==undefined);
    await c.query("SELECT set_config('app.time_target_member',$1,true)",[ctx.subject]);
    const identity=[ctx.tenantId,ctx.entityId,ctx.subject,branch,key];
    const current=(await c.query<Preference>('SELECT minutes,revision FROM '+table+' WHERE '+own,identity)).rows[0]??{minutes:null,revision:0};
    if(!command)return {branch,key,...current};
    const {minutes,expectedRevision}=command;
    if((minutes!==null&&(typeof minutes!=='number'||!Number.isSafeInteger(minutes)||minutes<0||minutes>52560000))||
       typeof expectedRevision!=='number'||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>2147483646)
      throw new ApiError('INVALID_REQUEST',400,'Choose a valid duration and saved target revision.');
    if(current.minutes===minutes)return {branch,key,...current};
    if(current.revision!==expectedRevision)throw conflict();
    const values=[...identity,minutes];
    const result=current.revision===0?
      await c.query<Preference>('INSERT INTO '+table+'(tenant_id,entity_id,member_id,branch_id,measure_key,minutes,revision) VALUES($1,$2,$3,$4,$5,$6,1) ON CONFLICT DO NOTHING RETURNING minutes,revision',values):
      await c.query<Preference>('UPDATE '+table+' SET minutes=$6,revision=revision+1 WHERE '+own+' AND revision=$7 RETURNING minutes,revision',[...values,expectedRevision]);
    if(!result.rows[0])throw conflict();
    return {branch,key,...result.rows[0]};
  },command===undefined);
}
