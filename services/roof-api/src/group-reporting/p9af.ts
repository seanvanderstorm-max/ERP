import {code} from './accounts.js';
import {roster} from './roster.js';
import {conflict,field,id,note,noteField,uuidField,type Rule,type V} from './model.js';
export const actions:Rule[]=[{phase:'P9AF',action:'map_source_account',title:'Map a local account to the group chart',scope:'group',
 fields:[uuidField('entityId','Contributing entity ID'),field('localCode','Local account code','text'),field('groupCode','Group account code','text'),noteField],
 async execute(env,d){const entityId=id(d.entityId),localCode=code(d.localCode),groupCode=code(d.groupCode);
 if(!roster(env).some(m=>m.entityId===entityId&&m.status==='accepted'))return conflict('Select an accepted participating entity.');
 if(!env.book.accounts?.some((a:V)=>a.code===groupCode))return conflict('Define the destination group account first.');
 const mappings:V[]=env.book.mappings??[],previous=mappings.find(m=>m.entityId===entityId&&m.localCode===localCode);
 if(previous?.groupCode===groupCode)return conflict('This mapping is already effective.');
 const mapping={entityId,localCode,groupCode};return {data:{...mapping,reason:note(d.reason)},result:{previous:previous??null,set:{mappings:[...mappings.filter(m=>m!==previous),mapping]}}};}}];
