import assert from 'node:assert/strict';
import {button,field,roofReportBrowser} from './roof-report-browser.mjs';
import {sectionCases} from '../../dist/tests/helpers/roof-section-cases.js';

const phase=process.argv[2];assert.ok(['P7GX','P7GY'].includes(phase));
const warranty=phase==='P7GX';
const program=warranty?'warranty':'agreements',phaseSource=warranty?'P7FS':'P7GM';
const title=warranty?'Warranty work queue':'Agreement work queue',back='Back to '+title.toLowerCase();
const kind=warranty?'registration_due':'milestone_evidence_due';
const asOf=warranty?'2025-05-30':'2025-08-01',earlier=warranty?'2025-05-29':'2025-07-31';
await roofReportBrowser(async({f,page,section,login,offsite,jobAtSameSite,detail})=>{
  const target=await section('Target roof with documented work'),evidence='Signed source for '+phase;
  await target.seed(...sectionCases[phaseSource].requires);
  const event=await target.save(phaseSource,{source:evidence});
  for(let i=0;i<10;i++){
    const other=await section('Earlier scheduled work '+(i+1));
    await other.seed(...sectionCases[phaseSource].requires);await other.save(phaseSource,{dueOn:earlier});
  }
  const hidden=await section('Another branch roof',await offsite(),'offsite');await hidden.seed(phaseSource);
  const done=await section('Resolved roof');
  if(warranty){await done.seed('P7FT');await done.save('P7FU',{status:'Confirmed registered',dueOn:'',owner:''});}
  else await done.seed('P7GO');
  const view=await jobAtSameSite('PROGRAM-VIEW');
  const archived=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+f.job.id,headers:{authorization:'writer','if-match':'1'},payload:{state:'archived'}});
  assert.equal(archived.statusCode,200,archived.body);
  await login();await button(page,title).click();
  const region=page.getByRole('region',{name:title,exact:true}),rows=region.getByRole('article');
  const query='/v1/roof-programs/'+program+'/work';
  const wait=params=>page.waitForResponse(r=>{
    const url=new URL(r.url());return r.request().method()==='GET'&&url.pathname===query&&Object.entries(params).every(([key,value])=>url.searchParams.get(key)===value);
  });
  await field(region,'Comparison date').fill(asOf);await field(region,'Work type').selectOption(kind);
  await field(region,'Items per page').selectOption('10');
  const [today]=await Promise.all([wait({due:'today',kind,asOf}),field(region,'Due status').selectOption('today')]);
  assert.equal(today.status(),200);const only=(await today.json()).items;
  assert.deepEqual(only.map(r=>[r.sectionId,r.sourceEventId,r.sourceSha256,r.sourceJobId,r.viewJobId]),[[target.id,event.id,event.sha256,f.job.id,view.id]]);
  const targetRow=rows.filter({hasText:target.name});await targetRow.waitFor();assert.equal(await rows.count(),1);
  assert.equal(await region.getByText(hidden.name,{exact:true}).count(),0);assert.equal(await region.getByText(done.name,{exact:true}).count(),0);
  const [all]=await Promise.all([wait({due:'all',kind,asOf}),field(region,'Due status').selectOption('all')]);
  assert.equal(all.status(),200);assert.equal((await all.json()).items.length,10);
  await rows.nth(9).waitFor();await button(region,'Next work page').click();await targetRow.waitFor();
  await detail(region,targetRow,event,evidence,back);
  await targetRow.waitFor();assert.equal(await rows.count(),1);assert.ok(await button(region,'Previous work page').isEnabled());
  const sectionRead=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/jobs/'+view.id+'/roof-sections/'+target.id);
  await button(targetRow,'Open roof section').click();
  const opened=await sectionRead;assert.equal(opened.status(),200);
  await page.getByRole('heading',{name:target.name,exact:true}).waitFor();
  await page.getByRole('heading',{name:view.number+' · '+view.name,exact:true}).waitFor();
  await page.getByRole('heading',{name:'Section history',exact:true}).waitFor();
  await page.getByText(evidence,{exact:true}).waitFor();
  await button(page,back).click();await targetRow.waitFor();
  assert.equal(await field(region,'Work type').inputValue(),kind);assert.equal(await field(region,'Comparison date').inputValue(),asOf);
  assert.equal(await field(region,'Items per page').inputValue(),'10');
  console.log(phase+' signed-in Chromium verified filtered duties, 11 source rows, closed and off-branch exclusions, archived source linkage and return to page 2.');
});
