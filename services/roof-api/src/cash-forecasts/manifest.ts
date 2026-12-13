import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {financeMember} from '../finance/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {history} from './service.js';
import {table,type V} from './model.js';
export async function forecastPreservation(c:PoolClient,ctx:RequestContext){
 const ids=(await c.query('SELECT plan_id FROM '+table+' WHERE revision=1 ORDER BY plan_id')).rows;if(!ids.length)return [];
 const now=await financeMember(c,ctx,'finance:export',false),plans:V[]=[];
 for(const row of ids){const env=await history({c,ctx:now,history:[],plan:null},row.plan_id);
   const commands=(await c.query('SELECT request_key AS key,command,request_sha256 AS sha256 FROM '+table+' WHERE plan_id=$1 ORDER BY revision',[row.plan_id])).rows;
   const evidence={id:row.plan_id,history:env.history,commands};plans.push({...evidence,sha256:proposalHash(evidence)});}
 return plans;
}
