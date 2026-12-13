import {contributions} from './contributions.js';
import {conflict,edition,eventField,exchange,historical,note,noteField,type Rule,type V} from './model.js';
export const actions:Rule[]=[{phase:'P9AJ',action:'check_completeness',title:'Check source coverage and unmapped accounts',scope:'group',fields:[noteField],async execute(env,d){
 const {members,sourceEditions,issues,coverageSha256,ready}=contributions(env),check={ready,issues,expectedCount:members.length,receivedCount:sourceEditions.length,sourceEditions:sourceEditions.map(s=>({entityId:s.fromEntityId,id:s.id,sha256:s.sha256})),coverageSha256};
 return {data:{reason:note(d.reason)},result:{...check,set:{completeness:check}}};}},{
 phase:'P9AJ',action:'withdraw_invitation',title:'Withdraw a pending invitation',scope:'group',
 fields:[eventField('invitation','Pending source invitation','invite_entity'),noteField],
 async execute(env,d){
 const e=historical(env,d.invitation,'invite_entity');
 if(env.history.some(w=>w.action==='withdraw_invitation'&&w.data.invitation.sha256===e.sha256))return conflict('This invitation was already withdrawn.');
 const sent=(await env.c.query('SELECT id,sha256 FROM '+exchange+" WHERE from_entity_id=$1 AND from_workbook_id=$2 AND from_sha256=$3 AND kind='invitation'",[env.ctx.entityId,env.workbookId,e.sha256])).rows[0];
 if(!sent||env.incoming.some(m=>m.kind==='acceptance'&&m.payload.invitation.id===sent.id))return conflict('Only an unaccepted addressed invitation can be withdrawn.');
 const data={invitation:edition(e),reason:note(d.reason)};
 return {data,result:{withdrawn:sent,set:{invitations:env.book.invitations.filter((r:V)=>r.entityId!==e.data.entityId)}},
 messages:[{kind:'withdrawal',label:e.data.legalName,toEntityId:e.data.entityId,toWorkbookId:null,payload:{invitation:sent}}]};
 }}];
