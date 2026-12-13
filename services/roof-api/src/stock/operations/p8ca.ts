import {conflict} from '../count-journal.js';
import {pinnedOperation} from './common.js';
import {field,operation,pin,reason,reference,type Definition} from './journal.js';
import {instant} from './p8bp.js';
import {defect} from './p8by.js';
import {repair} from './p8bz.js';
export const actions:Definition[]=[{
  phase:'P8CA',action:'clear_repaired_equipment_defect',title:'Clear an inspected equipment repair',actionGrants:['cost:read'],review:true,
  fields:[operation('defect','Open equipment defect',defect,'active'),operation('repair','Completed repair order',repair,'completed'),
    field('at','Inspection time with UTC offset','text'),field('evidence','Signed inspection evidence','text'),field('finding','Return-to-service finding','textarea')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.defect,defect,'active'),r=await pinnedOperation(env,d.repair,repair,'completed'),at=instant(d.at);
    if(a.recordId!==r.result.defect.recordId||r.result.defect.sha256!==a.sha256||r.result.equipmentId!==a.result.equipmentId)return conflict('Choose the completed repair for this exact open defect.');
    if(env.ctx.subject===r.actor||env.ctx.subject===r.result.technicianId)return conflict('An independent inspector must verify this repair.');
    if(at<r.result.completedAt)return conflict('The return-to-service inspection must follow the completed repair.');
    return {prior:a,status:'cleared',data:{defect:pin(a),repair:pin(r),at,evidence:reference(d.evidence),finding:reason(d.finding)},
      result:{...a.result,repair:pin(r),clearedAt:at,summary:a.result.tag+' · this inspected defect cleared.'}};
  }
}];
