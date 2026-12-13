import {groupCSV} from './group-csv.js';
import {eventField,note,noteField,pin,type Rule} from './model.js';
export const actions:Rule[]=[{
  phase:'P9AY',action:'request_group_export',title:'Request an approved group report CSV',scope:'group',grant:'finance:export',
  fields:[eventField('approval','Approved group close','review_group_close'),noteField],
  async execute(env,d){
    const {bytes,...report}=await groupCSV(env,d.approval);
    return {data:{approval:pin(d.approval),reason:note(d.reason)},result:report};
  }
}];
