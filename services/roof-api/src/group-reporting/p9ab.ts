import {bad,conflict,field,id,note,noteField,uuidField,wording,type Rule} from './model.js';
export const actions:Rule[]=[{phase:'P9AB',action:'invite_entity',title:'Invite a wholly owned source entity',scope:'group',
 fields:[uuidField('entityId','Source entity ID'),field('legalName','Source legal name','text'),field('ownershipBps','Direct ownership','select',['10000']),noteField],
 async execute(env,d){const entityId=id(d.entityId),legalName=wording(d.legalName,160,'the source legal name');
 if(entityId===env.ctx.entityId||d.ownershipBps!=='10000')return bad('Invite a distinct wholly owned legal entity.');
 if(env.history.some(e=>e.action==='invite_entity'&&e.data.entityId===entityId&&!env.history.some(w=>w.action==='withdraw_invitation'&&w.data.invitation.sha256===e.sha256)))return conflict('This entity already has an invitation for the group period.');
 const data={entityId,legalName,ownershipBps:'10000',reason:note(d.reason)};
 const roster=[...(env.book.invitations??[]),{entityId,legalName,ownershipBps:'10000'}];
 const {title,periodStart,periodEnd,currency}=env.book;
 return {data,result:{set:{invitations:roster}},messages:[{toEntityId:entityId,toWorkbookId:null,kind:'invitation',label:title+' · '+legalName,payload:{title,periodStart,periodEnd,currency,basis:'accrual',legalName,ownershipBps:'10000'}}]};}}];
