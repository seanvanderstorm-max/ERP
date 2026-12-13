import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import path from 'node:path';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase2a_synthetic')throw Error('Use the marked synthetic browser database.');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase();
let app,issuer,browser,listener;
const web=await mkdtemp(path.join(tmpdir(),'roofus-workflow-build-'));
try{
  issuer=await testIssuer();
  listener=createServer();
  await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=listener.address().port,origin='http://127.0.0.1:'+port;
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  await cp(path.resolve('../../dist'),web,{recursive:true});
  app=createApp({pool:db.pool,identity});await registerWeb(app,web);
  await new Promise((resolve,reject)=>listener.close(err=>err?reject(err):resolve()));
  listener=null;await app.listen({host:'127.0.0.1',port});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function login(name,grants=[...operatingGrants,...optionalOperatingGrants]){
    const subject='workflow-review-'+name;
    await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
      branchIds:[branchAId,branchA2Id],grants,operator:'workflow-review',reason:'Synthetic workspace navigation review'});
    issuer.control.subject=subject;
    const context=await browser.newContext({timezoneId:'America/Chicago'}),page=await context.newPage();
    page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});await nav.waitFor();
    return {page,context,nav};
  }

  const {page,context,nav}=await login('owner');
  if(process.argv[2]==='P9EU2'){
    const {fieldFixture}=await import('../../dist/tests/helpers/field-fixture.js');
    await fieldFixture(db);
    await nav.getByRole('button',{name:'Field records',exact:true}).click();
    await page.getByRole('button',{name:'New daily field record',exact:true}).click();
    const source=page.getByLabel('Approved field work package',{exact:true});
    await source.selectOption({index:1});
    const notes=page.getByLabel('Actual site observations',{exact:true});
    await notes.fill('Synthetic crew note to retain');
    const cancel=page.getByRole('button',{name:'Cancel',exact:true});
    for(const abandon of [()=>cancel.click(),()=>source.selectOption(''),()=>nav.getByRole('button',{name:'Jobs',exact:true}).click(),()=>page.getByRole('button',{name:'Refresh workspace',exact:true}).click()]){
      let warned=false;
      page.once('dialog',async dialog=>{warned=true;await dialog.dismiss();});
      await abandon();
      assert.equal(warned,true,'Leaving a changed daily report must ask first');
      assert.equal(await notes.inputValue(),'Synthetic crew note to retain');
    }
    const backWarning=page.waitForEvent('dialog').then(dialog=>dialog.dismiss());
    await Promise.all([backWarning,page.goBack()]);
    assert.equal(await notes.inputValue(),'Synthetic crew note to retain');
    assert.equal(new URL(page.url()).searchParams.get('view'),'field-records');
    const guardsReload=await page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
    assert.equal(guardsReload,true);
    page.once('dialog',dialog=>dialog.accept());await cancel.click();
    await page.getByRole('button',{name:'New daily field record',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true}))),true);
  }
  if(process.argv[2]==='P9EU2')console.log('Daily field draft retained across canceled form exit, package change, sidebar navigation, refresh and browser Back. Reload warned while dirty and cleared after discard.');
  const buttons=nav.locator('.roofus-nav-link');
  const labels=await buttons.allTextContents();
  assert.equal(labels.length,43);
  assert.equal(new Set(labels).size,labels.length);
  const groups=await nav.getByRole('heading',{level:2}).allTextContents();
  assert.deepEqual(groups,['Workspace','Sales and contracts','Jobs and field work','Purchasing and inventory','Customers and suppliers','Cash and banking','Planning and reporting','Setup and transfers']);
  const main=page.getByRole('main');
  const pageTitles={'Workspace':'Your workspace','Import & export':'Bulk transfer'};
  for(const label of labels){
    const item=nav.getByRole('button',{name:label,exact:true});
    await item.click();
    await main.getByRole('heading',{name:pageTitles[label]??label,level:1,exact:true}).waitFor();
    assert.equal(await item.getAttribute('aria-current'),'page',label);
    // Every destination must render its own workflow beyond the shared title and toolbar.
    await page.waitForFunction(()=>{
      const heading=document.querySelector('.protected-heading');
      const content=heading&&[...heading.parentElement.children].filter(el=>el!==heading&&el.matches('section,article,div,form,details,nav'));
      return content?.some(el=>el.innerText.trim().length>6);
    },null,{timeout:10000}).catch(()=>{throw Error('Missing workflow body for '+label)});
  }
  const stockGroup=nav.locator('details').filter({has:nav.page().getByRole('heading',{name:'Purchasing and inventory',exact:true})});
  await stockGroup.locator('summary').click();
  assert.equal(await stockGroup.getByRole('button',{name:'Purchasing',exact:true}).isVisible(),false);
  await stockGroup.locator('summary').click();
  await nav.getByRole('button',{name:'Inventory & stock counts',exact:true}).click();
  await main.getByRole('button',{name:'New stock count',exact:true}).waitFor();
  await nav.getByRole('button',{name:'Jobs',exact:true}).click();
  await main.getByRole('button',{name:'Physical stock counts',exact:true}).click();
  await main.getByRole('button',{name:'New stock count',exact:true}).waitFor();
  assert.equal(await nav.getByRole('button',{name:'Inventory & stock counts',exact:true}).getAttribute('aria-current'),'page');
  await nav.getByRole('button',{name:'Operating budgets',exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.get('view'),'operating-budgets');
  await page.reload();
  await main.getByRole('heading',{name:'Operating budgets',level:1,exact:true}).waitFor();
  await page.goBack();
  await main.getByRole('heading',{name:'Inventory & stock counts',level:1,exact:true}).waitFor();
  await page.goForward();
  await main.getByRole('heading',{name:'Operating budgets',level:1,exact:true}).waitFor();
  for(const width of [390,768]){
    await page.setViewportSize({width,height:844});
    const menu=page.getByRole('button',{name:'Open navigation',exact:true});
    await menu.click();
    await nav.getByRole('button',{name:'Contracts',exact:true}).click();
    await main.getByRole('heading',{name:'Contracts',exact:true,level:1}).waitFor();
    await main.getByRole('tab',{name:'Supplements',exact:true}).waitFor();
    assert.equal(await menu.getAttribute('aria-expanded'),'false');
    await menu.click();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement?.classList.contains('roofus-mobile-menu'));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'Horizontal overflow at '+width);
  }
  await page.setViewportSize({width:390,height:844});
  for(const label of labels){
    await page.getByRole('button',{name:'Open navigation',exact:true}).click().catch(async error=>{
      throw new Error('Mobile entry for '+label+' from '+await page.title()+' / '+(await page.locator('body').innerText()).slice(0,240)+' / '+errors.join(' | '),{cause:error});
    });
    await nav.getByRole('button',{name:label,exact:true}).click();
    await main.getByRole('heading',{name:pageTitles[label]??label,level:1,exact:true}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('main')?.innerText.split('\n').some(row=>row.startsWith('Loading ')),null,{timeout:10000});
    const overflow=await page.evaluate(()=>{
      if(document.documentElement.scrollWidth<=window.innerWidth)return [];
      return [...document.querySelectorAll('main *')].filter(el=>el.getBoundingClientRect().right>window.innerWidth+1)
        .slice(0,12).map(el=>[el.tagName,el.className,el.getAttribute('type'),Math.round(el.getBoundingClientRect().width)]);
    });
    assert.deepEqual(overflow,[],'Horizontal overflow on '+label+' '+JSON.stringify(overflow));
  }
  await context.close();
  const restricted=await login('limited',['scope:read','jobs:read']);
  for(const hidden of ['Inventory & stock counts','Cash forecast','Comparative statements','Management statements','Purchasing','Customer billing','Bank review','Contracts']){
    assert.equal(await restricted.nav.getByRole('button',{name:hidden,exact:true}).count(),0,hidden);
  }
  await restricted.nav.getByRole('button',{name:'Jobs',exact:true}).waitFor();
  await restricted.nav.getByRole('button',{name:'My recounts',exact:true}).waitFor();
  await restricted.page.goto(origin+'/workspace?view=management-statements');
  await restricted.page.getByRole('heading',{name:'Your workspace',level:1,exact:true}).waitFor();
  assert.equal(new URL(restricted.page.url()).searchParams.has('view'),false);
  const sample=await browser.newContext();
  const demo=await sample.newPage();demo.on('pageerror',e=>errors.push(e.message));
  await demo.goto(origin+'/demo');
  await demo.getByText('Sample company',{exact:true}).waitFor();
  await demo.getByRole('button',{name:'More tools',exact:true}).click();
  await demo.getByRole('navigation',{name:'Additional tools'}).getByRole('button',{name:'General ledger',exact:true}).click();
  await demo.getByRole('heading',{name:'General Ledger',level:1,exact:true}).waitFor();
  await demo.getByRole('link',{name:'Protected workspace',exact:true}).click();
  await demo.getByRole('link',{name:'Sign in to RoofUs',exact:true}).waitFor();
  await sample.close();
  assert.deepEqual(errors,[]);assert.ok(issuer.control.pkceChecked);
  console.log((process.argv[2]??'P9EU1')+' signed-in Chromium opened all '+labels.length+' unique destinations across eight work areas, checked both stock-count entry points, role visibility, mobile and tablet navigation, focus return, viewport fit, report bookmarks and the sample accounting boundary.');
}finally{
  if(listener?.listening)await new Promise(resolve=>listener.close(resolve));
  await browser?.close();await app?.close();await issuer?.close();await db.close();await rm(web,{recursive:true,force:true});
}
