import {field,note,noteField,period,wording,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AA',action:'create_group',title:'Create a group reporting period',scope:'new',
 fields:[field('title','Group reporting name','text'),field('periodStart','Period starts','date'),field('periodEnd','Period ends','date'),noteField],
 async execute(env,d){const data={title:wording(d.title,160,'the group name'),...period(d.periodStart,d.periodEnd),reason:note(d.reason)};
  return {data,result:{...data,kind:'group',currency:'USD',scope:'wholly_owned_direct',set:{parentEntityId:env.ctx.entityId,groupId:env.workbookId}}};}}];
