import type {Pool} from 'pg';
import {takeoffFixture} from './takeoff-fixture.js';
import {geometryInput} from './geometry-data.js';
import {operatingGrants,provisionMembership} from '../../scripts/provision-identity.js';
import {processingWorkerGrants,resolveProcessingWorker} from '../../src/takeoffs/processing.js';
import {takeoffCommand} from '../../src/takeoffs/service.js';
export async function processingFixture(db:{pool:Pool;owner:Pool},options:{clean?:boolean;geometry?:boolean}={}){
 const f=await takeoffFixture(db,options.clean??true);
 async function member(subject:string,grants:string[]){return provisionMembership(db.owner,{issuer:'https://processing.synthetic.invalid',subject,tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchIds:[...f.ctx.branchIds],grants,operator:'synthetic-processing-test',reason:'Explicit scoped task authority fixture'});}
 const human=await member('processing-user',[...operatingGrants]),reviewer=await member('processing-reviewer',[...operatingGrants]),worker=await member('processing-worker',[...processingWorkerGrants]);
 const ctx={...f.ctx,subject:human.id},reviewerContext={...ctx,subject:reviewer.id},workerContext=await resolveProcessingWorker(db.pool,worker.id),input={...f.input,...(options.geometry?{input:geometryInput()}:{})};
 const takeoff=(await takeoffCommand(db.pool,ctx,'create',input,'processing-input')).result.record;return {...f,ctx,reviewer:reviewerContext,worker:workerContext,input,takeoff,humanId:human.id,workerId:worker.id};
}
