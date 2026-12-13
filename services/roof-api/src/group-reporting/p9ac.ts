import {inboxPin} from './service.js';
import {conflict,field,note,noteField,table,exchange,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AC',action:'accept_group_invitation',title:'Accept a group reporting invitation',scope:'inbox',review:true,
 fields:[field('invitation','Addressed invitation','exchange',['invitation']),noteField],
 async execute(env,d){const invitation=await inboxPin(env,d.invitation,'invitation'),p=invitation.payload;
 const withdrawn=await env.c.query('SELECT 1 FROM '+exchange+" WHERE to_entity_id=$1 AND from_workbook_id=$2 AND kind='withdrawal' AND envelope#>>'{payload,invitation,id}'=$3",[env.ctx.entityId,invitation.fromWorkbookId,invitation.id]);
 if(withdrawn.rowCount)return conflict('The reporting entity withdrew this invitation. Choose a current invitation.');
 const prior=await env.c.query('SELECT 1 FROM '+table+" WHERE action='accept_group_invitation' AND event#>>'{data,invitation,id}'=$1",[invitation.id]);
 if(prior.rowCount)return conflict('This invitation already established a source workbook.');
 const groupId=invitation.fromWorkbookId,parentEntityId=invitation.fromEntityId;
 const data={invitation:{id:invitation.id,sha256:invitation.sha256},reason:note(d.reason)};
 return {data,result:{kind:'source',title:p.legalName+' · '+p.title,periodStart:p.periodStart,periodEnd:p.periodEnd,set:{groupId,parentEntityId,legalName:p.legalName,basis:p.basis}},
 messages:[{toEntityId:parentEntityId,toWorkbookId:groupId,kind:'acceptance',label:p.legalName,payload:{invitation:data.invitation,periodStart:p.periodStart,periodEnd:p.periodEnd,legalName:p.legalName,ownershipBps:'10000'}}]};}}];
