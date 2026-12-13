import {type Env,type V} from './model.js';
export function roster(env:Env):V[]{
 const members:V[]=[{entityId:env.ctx.entityId,workbookId:env.workbookId,label:env.book.title,status:'accepted',role:'parent'}];
 for(const invite of env.history.filter(e=>e.action==='invite_entity')){
   if(env.history.some(e=>e.action==='withdraw_invitation'&&e.data.invitation.sha256===invite.sha256))continue;
   const ack=env.incoming.find(m=>m.kind==='acceptance'&&m.fromEntityId===invite.data.entityId&&m.payload.periodStart===env.book.periodStart&&m.payload.periodEnd===env.book.periodEnd);
   members.push({entityId:invite.data.entityId,workbookId:ack?.fromWorkbookId??null,label:invite.data.legalName,status:ack?'accepted':'invited',role:'subsidiary'});}
 return members;}
