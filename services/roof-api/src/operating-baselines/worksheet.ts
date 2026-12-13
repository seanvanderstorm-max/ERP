import {createHash} from 'node:crypto';
import {measures} from './definitions.js';

export const movementGroups=['increased','decreased','unchanged','selected_only','previous_only'] as const;
type Totals={n:number;previousVisits:number|null;selectedVisits:number|null;previousExcess:number|null;selectedExcess:number|null;contribution:number};
type Review={branch:string;key:string;zone:string;previousDay:string;day:string;minutes:number;reconciliation?:Record<string,Totals>};
function textCell(s:string){
  const value=/^[\s\u0000-\u001f]*[=+@\-＝＋－＠]/u.test(s)?"'"+s:s;
  return '"'+value.replaceAll('"','""')+'"';
}
export function worksheet(review:Review,entity:string){
  const values=review.reconciliation;
  if(!values?.all)throw Error('The worksheet requires the reconciled weekly totals.');
  const title=measures.find(m=>m.key===review.key)!.title;
  const context=[entity,review.branch,review.key,title,review.zone,review.previousDay,review.day].map(textCell);
  const lines=['entity_id,branch_id,measure_key,measure,branch_timezone,previous_week_ending,selected_week_ending,target_minutes,record_group,records,previous_visits,selected_visits,previous_excess_seconds,selected_excess_seconds,net_contribution_seconds'];
  for(const group of ['all',...movementGroups]){
    const row=values[group];
    lines.push([...context,review.minutes,group,row?.n??0,row?.previousVisits??'',row?.selectedVisits??'',
      row?.previousExcess??'',row?.selectedExcess??'',row?.contribution??0].join(','));
  }
  const bytes=lines.join('\r\n')+'\r\n';
  return {bytes,sha256:createHash('sha256').update(bytes,'utf8').digest('hex'),
    filename:'roofus-weekly-'+review.key+'-'+review.day+'-'+review.minutes+'min.csv'};
}
