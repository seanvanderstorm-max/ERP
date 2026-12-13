import {randomBytes} from 'node:crypto';
import type {Pool} from 'pg';
import {completedEstimateSource} from './estimate-data.js';
import {estimateCommand} from '../../src/estimates/service.js';
import {proposalCommand} from '../../src/proposals/service.js';
import {emptyContent} from '../../src/proposals/presentation.js';
import {deliveryCommand} from '../../src/deliveries/service.js';
import {syntheticDeliveryAdapter} from './delivery-adapter.js';
export async function deliveryFixture(db:{pool:Pool;owner:Pool},existingSource?:Awaited<ReturnType<typeof completedEstimateSource>>){
 const f=existingSource??await completedEstimateSource(db),ctx=f.ctx,reviewer={...ctx,subject:'independent-delivery-reviewer'};
 const estimate=(await estimateCommand(db.pool,ctx,'create',{title:'Delivery estimate',inspectionId:f.inspection.id,sourceRevision:3,commercial:f.commercial},'delivery-source-estimate')).result.record;
 await estimateCommand(db.pool,ctx,'submit',{reason:'Fixture reviewed'},'delivery-source-submit',estimate.id,1);await estimateCommand(db.pool,reviewer,'approve',{notes:'Fixture approved',acknowledgeLoss:false},'delivery-source-approve',estimate.id,2);
 const proposal=(await proposalCommand(db.pool,ctx,'create',{title:'Frozen roof proposal',estimateId:estimate.id,sourceRevision:3},'delivery-source-proposal')).result.record;
 const content={...emptyContent(),companyName:'Synthetic roof company',includedScope:'Full approved roof scope <script>alert(1)</script>',exclusions:'Gutters excluded',alternativesNote:'None',paymentTerms:'Explicit synthetic test terms',issueDate:'2026-10-17',validUntil:'2099-11-17',pricingPresentation:'itemized'};
 const saved=(await proposalCommand(db.pool,ctx,'update',{title:proposal.title,content},'delivery-source-terms',proposal.id,1)).result.record;
 await proposalCommand(db.pool,ctx,'submit',{reason:'Ready'},'delivery-source-proposal-submit',proposal.id,2);await proposalCommand(db.pool,reviewer,'prepare',{notes:'Exact preview reviewed',presentationSha256:saved.presentationSha256},'delivery-source-prepare',proposal.id,3);
 const adapterKey=randomBytes(32).toString('hex'),options={adapter:syntheticDeliveryAdapter(db.pool,adapterKey),now:()=>Date.parse('2026-10-17T18:00:00Z')};
 const input={proposalId:proposal.id,sourceRevision:4,sender:{name:'Synthetic sender',email:'sender@roofus.invalid'},recipient:{name:'Synthetic customer',email:'customer@example.invalid'},expiresAt:'2026-10-18T18:00:00Z',reason:'Controlled local fixture'};
 const create=(key='fixture-envelope')=>deliveryCommand(db.pool,ctx,'create',input,key,undefined,undefined,options);
 return {...f,ctx,reviewer,estimate,proposal,input,options,adapterKey,create};
}
