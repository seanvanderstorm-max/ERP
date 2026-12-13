import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {financeMember} from '../finance/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {loadGroup} from './service.js';
import {corrupt,table,exchange} from './model.js';
export async function groupPreservation(c:PoolClient,ctx:RequestContext){
 const groups=(await c.query('SELECT workbook_id FROM '+table+' WHERE revision=1 ORDER BY workbook_id')).rows;
 const messages=(await c.query('SELECT * FROM '+exchange+' ORDER BY id')).rows;
 if(!groups.length&&!messages.length)return null;
 const now=await financeMember(c,ctx,'finance:export',false),workbooks=[];
 for(const r of groups){const env=await loadGroup(c,now,r.workbook_id);
 const commands=(await c.query('SELECT request_key,request_sha256,command FROM '+table+' WHERE workbook_id=$1 ORDER BY revision',[r.workbook_id])).rows;
 workbooks.push({id:r.workbook_id,events:env.history,commands});}
 const exchanges=messages.map(r=>{if(proposalHash(r.envelope)!==r.sha256)return corrupt();return {envelope:r.envelope,sha256:r.sha256};});
 const records={workbooks,exchanges};return {...records,sha256:proposalHash(records)};}
