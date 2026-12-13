import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../..');
const dist=path.join(root,'dist');
const subject='11111111-1111-4111-8111-111111111111',tenantId='22222222-2222-4222-8222-222222222222';
const entityId='33333333-3333-4333-8333-333333333333',branchId='44444444-4444-4444-8444-444444444444';
const scheduleId='55555555-5555-4555-8555-555555555555',requester='66666666-6666-4666-8666-666666666666';
const context={subject,tenantId,entityId,branchIds:[branchId],grants:['scope:read','customers:read','properties:read','jobs:read','tenant.audit:hold','tenant.audit:review']};
const features=[['core.roofing','Core roofing','enabled'],['ai.takeoff','AI takeoff','disabled'],['operations.inventory','Inventory operations','not_configured'],
 ['core.accounting','Accounting','not_configured'],['commercial.progress_billing','Commercial progress billing','not_configured'],
 ['service.lifecycle','Service lifecycle','not_configured'],['integrations.api','Integrations API','not_configured'],
 ['tenant.export','Tenant data export','not_configured'],['tenant.audit','Tenant audit','enabled'],['crm.pipeline','CRM pipeline','not_configured']]
 .map(([code,name,state])=>({code,name,state,description:`Synthetic ${name.toLowerCase()} access`}));
const snapshot={configuration:'configured',enforcement:'configured_features_only',permissionModel:'user_permissions_and_scope_remain_authoritative',features,
 routeFeatures:[{code:'tenant.audit',workflows:['Read-only tenant export activity history','Two-person export-audit legal holds','Versioned export-audit retention schedules with independent review']} ]};
const proposal={eventId:'77777777-7777-4777-8777-777777777777',scheduleId,scheduleVersion:1,revision:1,action:'schedule_proposed',actorId:requester,
 reason:'Record the company retention schedule after policy review',requestId:'88888888-8888-4888-8888-888888888888',policyReference:'POL-RET-2026 § 4.2',
 retentionDays:365,effectiveAt:'2026-12-12T12:00:00.000Z',supersedesScheduleId:null,branchIds:[branchId],occurredAt:'2026-12-05T11:00:00.000Z',eventSha256:'a'.repeat(64)};
let decision=null,commandBody=null;
const json=(response,value,status=200)=>{response.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});response.end(JSON.stringify(value));};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url??'/',`http://${req.headers.host??'127.0.0.1'}`);
  if(url.pathname==='/auth/session')return json(res,{context,csrfToken:'synthetic-ui-csrf'});
  if(url.pathname==='/v1/operating-records/scope')return json(res,{tenants:[{id:tenantId,slug:'synthetic'}],entities:[{id:entityId,code:'TEST',name:'Synthetic Tenant'}],branches:[{id:branchId,code:'TEST',name:'Synthetic Branch'}]});
  if(url.pathname==='/v1/workspace-catalog/check')return json(res,{scope:context,fingerprints:{customers:'a'.repeat(64),properties:'a'.repeat(64),jobs:'a'.repeat(64)}});
  if(/^\/v1\/workspace-catalog\/(customers|properties|jobs)$/.test(url.pathname))return json(res,{records:[],nextCursor:null,catalogFingerprint:'a'.repeat(64),scope:context});
  if(url.pathname==='/v1/tenant/entitlements')return json(res,snapshot);
  if(url.pathname==='/v1/tenant/export-audit')return json(res,{format:'roofus-tenant-export-audit-v1',events:[],nextCursor:null,scope:{tenantId,entityId,branchIds:[branchId]}});
  if(url.pathname==='/v1/tenant/export-audit/holds'&&req.method==='GET')return json(res,{format:'roofus-tenant-export-audit-holds-v1',events:[],nextCursor:null,scope:{tenantId,entityId,branchIds:[branchId]}});
  if(url.pathname==='/v1/tenant/export-audit/retention'&&req.method==='GET'){
   const approved=decision?{...proposal,eventId:randomUUID(),revision:2,action:'schedule_approved',actorId:subject,reason:decision,
    requestId:randomUUID(),occurredAt:'2026-12-05T12:00:00.000Z',eventSha256:'b'.repeat(64)}:null;
   const preview=schedule=>schedule?{scheduleId:schedule.scheduleId,asOf:schedule.effectiveAt,beyondDurationCount:1,heldConflictCount:1}:null;
   return json(res,{format:'roofus-tenant-export-retention-v1',events:approved?[approved,proposal]:[proposal],nextCursor:null,latestVersion:1,
    approvedSchedule:approved,effectiveSchedule:null,pendingSchedule:approved?null:proposal,
    impactPreview:{effectiveSchedule:null,approvedSchedule:preview(approved),pendingSchedule:preview(approved?null:proposal)},
    scope:{tenantId,entityId,branchIds:[branchId]}});
  }
  if(url.pathname==='/v1/tenant/export-audit/retention'&&req.method==='POST'){
   if(req.headers['x-csrf-token']!=='synthetic-ui-csrf'||req.headers.origin!==`http://${req.headers.host}`)return json(res,{error:'FORBIDDEN',message:'Synthetic CSRF check failed'},403);
   let body='';for await(const chunk of req)body+=chunk;commandBody=JSON.parse(body);
   if(commandBody.action!=='approve'||commandBody.scheduleId!==scheduleId||commandBody.expectedRevision!==1||typeof commandBody.reason!=='string')return json(res,{error:'INVALID_REQUEST',message:'Unexpected synthetic command'},400);
   decision=commandBody.reason;
   const event={...proposal,eventId:randomUUID(),revision:2,action:'schedule_approved',actorId:subject,reason:decision,requestId:randomUUID(),
    occurredAt:'2026-12-05T12:00:00.000Z',eventSha256:'b'.repeat(64)};
   return json(res,{format:'roofus-tenant-export-retention-command-v1',event,state:'approved'});
  }
  const requested=decodeURIComponent(url.pathname),candidate=path.resolve(dist,'.'+requested);
  if(!candidate.startsWith(dist+path.sep))return json(res,{error:'NOT_FOUND'},404);
  let file=candidate;try{if((await stat(file)).isDirectory())file=path.join(file,'index.html');}catch{file=path.join(dist,'index.html');}
  const ext=path.extname(file),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff':'font/woff','.woff2':'font/woff2'}[ext]??'application/octet-stream';
  res.writeHead(200,{'content-type':mime,'cache-control':'no-store'});res.end(await readFile(file));
 }catch(error){json(res,{error:'SYNTHETIC_SERVER_ERROR',message:String(error)},500);}
});
await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;let browser;
try{
 const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const page=await browser.newPage({timezoneId:'America/Chicago'});page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/workspace');await page.getByRole('navigation',{name:'Main navigation'}).waitFor();
 await page.getByRole('navigation',{name:'Administration'}).getByRole('button',{name:'Access & session',exact:true}).click();
 const panel=page.locator('.tenant-entitlements');await panel.getByRole('heading',{name:'Workspace feature entitlements',exact:true}).waitFor();
 await panel.getByRole('button',{name:'Load retention schedule',exact:true}).click();
 await panel.getByTestId('retention-pending').getByText('Version 1 awaiting independent review').waitFor();
 await panel.getByRole('button',{name:'Approve version',exact:true}).click();
 await panel.getByLabel('Reason for approve').fill('Independent reviewer confirms the company policy reference');
 await panel.getByRole('button',{name:'Record schedule decision',exact:true}).click();
 await panel.getByTestId('retention-approved').getByText(/Approved upcoming version 1: 365 days/).waitFor();
 assert.equal(commandBody.action,'approve');assert.equal(commandBody.expectedRevision,1);
 assert.equal(await panel.getByText(/Review only—no history is deleted\./).count(),1);
 assert.deepEqual(errors,[],'Retention schedule Settings UI has no browser runtime errors.');
 console.log('P11R signed-in Chromium retention schedule review workflow passed.');console.log('ℹ tests 1');console.log('ℹ pass 1');console.log('ℹ fail 0');
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
