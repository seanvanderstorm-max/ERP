import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRecord} from '../../dist/src/commands/receipt.js';
import {claimCommand} from '../../dist/src/claims/service.js';

export async function verify({login,db}){
  const editor=await login('contract-operator',{open:false});
  const {ctx,page}=editor;
  const create=async(kind,payload)=>(await createRecord(db.pool,ctx,{kind,key:randomUUID(),payload})).result.record;
  const customer=await create('customers',{displayName:'Contract section test owner'});
  const property=await create('properties',{customerId:customer.id,addressLine1:'1 Test Ave',city:'Fort Worth',stateCode:'TX',postalCode:'76102'});
  const job=await create('jobs',{customerId:customer.id,propertyId:property.id,branchId:ctx.branchIds[0],number:'CT-1',name:'Roof replacement'});
  const commercial=await create('jobs',{customerId:customer.id,propertyId:property.id,branchId:ctx.branchIds[0],number:'CT-2',name:'Commercial apartment roofing'});
  for(const ref of ['LOSS-ONE','LOSS-TWO']){
    await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:{
      carrier:'Synthetic insurance',claimReference:ref,lossDate:'2026-01-05',adjusterName:'',adjusterContact:'',status:'reported',notes:''
    }},randomUUID());
  }
  await page.reload();await page.setViewportSize({width:1280,height:900});
  const open=async p=>p.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Contracts',exact:true}).click();
  await open(page);
  const tabs=page.getByRole('tablist',{name:'Contract sections'});
  await tabs.waitFor();
  assert.equal(await tabs.getByRole('tab').count(),3);
  await tabs.getByRole('tab',{name:'Supplements',exact:true}).click();
  await page.getByRole('combobox',{name:'Contract job'}).selectOption(job.id);
  await page.getByRole('combobox',{name:'Contract claim'}).selectOption({label:'Synthetic insurance · LOSS-TWO'});
  const selected=await page.getByRole('combobox',{name:'Contract claim'}).inputValue();
  await page.getByRole('button',{name:'New supplement',exact:true}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await tabs.getByRole('tab',{name:'Change Orders',exact:true}).click();
  await page.getByRole('button',{name:'Record externally signed base',exact:true}).waitFor();
  assert.equal(await page.getByRole('combobox',{name:'Contract claim'}).inputValue(),selected);
  await page.getByRole('button',{name:'Record externally signed base',exact:true}).click();
  await page.getByRole('button',{name:'Cancel amendment entry',exact:true}).click();
  await tabs.getByRole('tab',{name:'Change Orders'}).focus();await page.keyboard.press('ArrowLeft');
  await page.getByRole('button',{name:'New supplement',exact:true}).waitFor();
  assert.equal(await tabs.getByRole('tab',{name:'Supplements'}).getAttribute('aria-selected'),'true');
  await tabs.getByRole('tab',{name:'Change Orders'}).click();
  await page.getByRole('combobox',{name:'Contract job'}).selectOption(commercial.id);
  await page.getByRole('button',{name:'Open signed job changes'}).click();
  await page.getByText('No signed changes visible on this page.').waitFor();
  await page.getByRole('button',{name:'Open pending job changes'}).click();
  await page.getByRole('button',{name:'Record pending job change'}).click();
  await page.getByText('No insurance claims have been recorded for this job.').waitFor();
  const jobReader=await login('job-only-reader',{grants:['jobs:read','contracts:read','finance:read','scope:read'],open:false});
  await open(jobReader.page);
  await jobReader.page.getByRole('button',{name:'Open pending job changes'}).click();
  await jobReader.page.getByText('No pending change observations visible on this page.').waitFor();
  assert.equal(await jobReader.page.getByRole('button',{name:'Record pending job change'}).count(),0);
  assert.equal(await jobReader.page.getByRole('combobox',{name:'Contract claim'}).count(),0);
  const reader=await login('contract-supplement-reader',{grants:ctx.grants.filter(g=>!g.startsWith('contracts:')&&g!=='supplements:write'),open:false});
  await open(reader.page);
  await reader.page.getByRole('combobox',{name:'Contract job'}).selectOption(job.id);
  await reader.page.getByRole('combobox',{name:'Contract claim'}).waitFor();
  assert.equal(await reader.page.getByRole('tab',{name:'Change Orders'}).count(),0);
  assert.equal(await reader.page.getByRole('button',{name:'New supplement'}).count(),0);
  const oldPath=page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true});
  await oldPath.click();
  const existingJob=page.getByLabel('Claim job');await existingJob.waitFor();
  if(await existingJob.inputValue()!==job.id)await existingJob.selectOption(job.id);
  await page.getByRole('article').filter({hasText:'LOSS-TWO'}).getByRole('button',{name:'Open claim'}).click();
  await page.getByRole('button',{name:'Open supplements in Contracts'}).click();
  await page.getByRole('button',{name:'New supplement',exact:true}).waitFor();
  assert.equal(await tabs.getByRole('tab',{name:'Supplements'}).getAttribute('aria-selected'),'true');
  assert.equal(await page.getByLabel('Contract job').inputValue(),job.id);
  assert.equal(await page.getByLabel('Contract claim').inputValue(),selected);
  await page.getByRole('button',{name:'Open insurance claim',exact:true}).click();
  await page.getByRole('heading',{name:'Synthetic insurance · LOSS-TWO',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'New supplement',exact:true}).count(),0);
  assert.equal(await page.getByRole('region',{name:'Customer amendments'}).count(),0);
  await page.getByRole('button',{name:'Open change orders in Contracts'}).click();
  await page.getByRole('button',{name:'Record externally signed base',exact:true}).waitFor();
  assert.equal(await tabs.getByRole('tab',{name:'Change Orders'}).getAttribute('aria-selected'),'true');
  assert.equal(await page.getByLabel('Contract claim').inputValue(),selected);
  return 'opened both Contracts tabs from the second of two claims and returned to that exact claim, verified a single editing destination, used signed and pending changes without a claim and checked keyboard, job-only and supplement-only permissions.';
}
