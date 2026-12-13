import {conflict} from '../count-journal.js';
import {oneOf} from './common.js';
import {field,history,pin,reason,reference,type Definition} from './journal.js';
import {assetField,custodian,later,place,sourceEquipment,updateAsset} from './p8bp.js';
export const actions:Definition[]=[{
  phase:'P8BR',action:'inspect_equipment_return',title:'Inspect returned equipment',review:true,
  fields:[assetField(),field('holderId','Receiving yard custodian','member'),field('location','Return location','text'),
    field('at','Return time with UTC offset','text'),{...field('condition','Inspection result','select'),choices:['ready','defective']},
    field('report','Signed return report reference','text'),field('notes','Inspection observations','textarea')],
  async execute(env,d){
    const previous=await sourceEquipment(env,d.equipment),asset=previous.result.asset;
    const recovery=asset.custody==='yard'&&asset.condition==='inspection_required';
    if(asset.custody!=='checked_out'&&!recovery)return conflict('Choose checked-out equipment or a recovered unit awaiting inspection.');
    const at=later(d.at,asset.at),condition=oneOf(d.condition,['ready','defective']),holderId=await custodian(env,d.holderId),location=place(d.location);
    const report=reference(d.report),notes=reason(d.notes);
    const checkout=recovery?null:(await history(env.c,env.branchId,previous.recordId,asset.checkoutRevision)).at(-1)!.event;
    return updateAsset(previous,{at,condition,holderId,location,report,notes},{at,condition,conditionRevision:previous.revision+1,holderId,location,custody:'yard',activeBooking:null,checkoutRevision:null,checkedOutAt:null},
      asset.tag+' inspected · '+condition+'.',{checkout:checkout?pin(checkout):null,departedAt:asset.checkedOutAt??null,returnedAt:at,previousHolderId:asset.holderId,inspectionReport:report,booking:asset.activeBooking??null});
  }
}];
