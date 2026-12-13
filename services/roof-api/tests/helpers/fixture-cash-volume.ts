import {randomUUID} from 'node:crypto';
import {proposalHash} from '../../src/proposals/presentation.js';
import {withScope} from '../../src/db/scope.js';
import {openingData,type cashFixture} from './cash-planning-fixture.js';
/** Batch-load the same immutable signed event format in the isolated synthetic fixture only. */
export async function forecastPlanVolume(f:Awaited<ReturnType<typeof cashFixture>>,count=2002){
 if(!(await f.db.owner.query("SELECT current_database()='roof_phase2a_test' AND shobj_description(oid,'pg_database')='roof_phase2a_synthetic' AS ok FROM pg_database WHERE datname=current_database()")).rows[0]?.ok)throw Error('Synthetic cash volume fixture required');
 const prefix='00000000-0000-4000-8000-',stamp=new Date().toISOString(),roots:Record<string,unknown>[]=[];
 for(let i=1;i<=count;i++){const id=prefix+String(i).padStart(12,'0'),title='Volume cash plan '+String(i).padStart(4,'0'),data={...openingData,title},command={action:'propose_opening',data};
   const e={id,planId:id,revision:1,priorSha256:null,tenantId:f.admin.tenantId,entityId:f.admin.entityId,phase:'P9A',action:command.action,actor:f.admin.subject,createdAt:stamp,data,result:{title,startOn:data.startOn,observedOn:data.observedOn,status:'pending'}};
   roots.push({id,event:e,hash:proposalHash(e),command,requestHash:proposalHash(command)});}
 await withScope(f.db.owner,f.admin,async c=>{for(let i=0;i<roots.length;i+=200)await c.query(`INSERT INTO roof_ops.cash_forecast_event (tenant_id,entity_id,plan_id,id,revision,actor,action,event,event_sha256,request_key,command,request_sha256)
 SELECT $1,$2,(j->>'id')::uuid,(j->>'id')::uuid,1,$3,'propose_opening',j->'event',j->>'hash','volume-'||(j->>'id'),j->'command',j->>'requestHash' FROM jsonb_array_elements($4::jsonb) j`,[f.admin.tenantId,f.admin.entityId,f.admin.subject,JSON.stringify(roots.slice(i,i+200))]);});
 const title='Late register '+randomUUID(),proposal=await f.saveCash('propose_opening',{...openingData,title}),head=await f.saveCash('approve_opening',{reason:'Checked the late register plan.'},proposal,'reviewer');
 return {head,lateId:head.planId,title,prefix,count};}

