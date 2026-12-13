import {conflict} from '../count-journal.js';
import {oneOf} from './common.js';
import {field,pin,reason,reference,type Definition} from './journal.js';
import {assetField,custodian,later,place,sourceEquipment,updateAsset} from './p8bp.js';
const missing='report_equipment_missing';
export const actions:Definition[]=[{
  phase:'P8BS',action:missing,title:'Report missing equipment',
  fields:[assetField(),field('at','Reported missing time with UTC offset','text'),field('report','Loss report','text')],
  async execute(env,d){
    const previous=await sourceEquipment(env,d.equipment),asset=previous.result.asset;
    if(!['checked_out','yard'].includes(asset.custody))return conflict('This equipment already has an unresolved or final loss.');
    const at=later(d.at,asset.at),report=reference(d.report);
    return updateAsset(previous,{at,report},{at,custody:'missing'},asset.tag+' reported missing.',{lastHolderId:asset.holderId,lastLocation:asset.location,
      previousCustody:pin(previous),previousCondition:asset.condition,report});
  }
},{
  phase:'P8BS',action:'resolve_equipment_loss',title:'Resolve an equipment loss',review:true,
  fields:[assetField(),{...field('decision','Loss disposition','select'),choices:['recovered','authorized_loss']},
    field('at','Decision time with UTC offset','text'),field('holderId','Accountable custodian','member'),
    field('location','Location recorded in decision','text'),field('evidence','Review evidence','text'),field('notes','Review reason','textarea')],
  async execute(env,d){
    const previous=await sourceEquipment(env,d.equipment),asset=previous.result.asset;
    if(previous.action!==missing||asset.custody!=='missing'||previous.actor===env.ctx.subject)return conflict('Choose an open loss reported by a different person.');
    const at=later(d.at,asset.at),decision=oneOf(d.decision,['recovered','authorized_loss']),holderId=await custodian(env,d.holderId),location=place(d.location);
    const evidence=reference(d.evidence),notes=reason(d.notes);
    return updateAsset(previous,{decision,at,holderId,location,evidence,notes},{at,holderId,location,
      custody:decision==='recovered'?'yard':'lost',condition:decision==='recovered'?'inspection_required':asset.condition},
      asset.tag+' · '+decision+'.',{loss:pin(previous),lastHolderId:asset.holderId});
  }
}];
