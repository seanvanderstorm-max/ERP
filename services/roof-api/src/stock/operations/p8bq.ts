import {conflict} from '../count-journal.js';
import {assertDispatchable} from './p8by.js';
import {field,reference,type Definition} from './journal.js';
import {assetField,custodian,later,place,sourceEquipment,updateAsset} from './p8bp.js';
export const actions:Definition[]=[{
  phase:'P8BQ',action:'transfer_equipment_custody',title:'Assign equipment to a custodian',
  fields:[assetField(),field('holderId','Receiving custodian','member'),field('location','Check-out destination','text'),
    field('at','Handoff time with UTC offset','text'),field('sourceReference','Handoff evidence','text')],
  async execute(env,d){
    const previous=await sourceEquipment(env,d.equipment),asset=previous.result.asset;
    if(asset.custody!=='yard')return conflict('Only ready equipment held at the yard can be assigned.');
    await assertDispatchable(env,previous);
    const holderId=await custodian(env,d.holderId),at=later(d.at,asset.at),location=place(d.location);
    if(holderId===asset.holderId)return conflict('Select the receiving custodian.');
    const sourceReference=reference(d.sourceReference);
    return updateAsset(previous,{holderId,location,at,sourceReference},{holderId,location,at,custody:'checked_out',checkedOutAt:at,checkoutRevision:previous.revision+1},
      asset.tag+' checked out to '+location+'.',{previousHolderId:asset.holderId,sourceReference});
  }
}];
