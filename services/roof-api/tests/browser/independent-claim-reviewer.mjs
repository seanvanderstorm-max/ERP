import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {provisionMembership} from '../../dist/scripts/provision-identity.js';
import {navigateToSavedClaim} from './scope-source-entry.mjs';

export async function waitForStaffSessionWindow(page){
  const session=await page.request.get(new URL('/auth/session',page.url()).href);
  assert.equal(session.status(),200);
  const seconds=Number(session.headers()['x-ratelimit-reset']);
  assert.ok(Number.isFinite(seconds)&&seconds>=0,'Expected a session rate-limit reset interval.');
  await session.dispose();
  await wait(seconds*1000+250);
}

export async function withClaimReviewer(page,{db,ctx,issuer},work,subject='independent-claim-reviewer',navigate=navigateToSavedClaim){
  const previous=issuer.control.subject;
  await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:ctx.branchIds,
    grants:ctx.grants,operator:'browser-test',reason:'Independent synthetic claim review'});
  const context=await page.context().browser().newContext({timezoneId:'America/Chicago'}),errors=[];
  try{
    const reviewer=await context.newPage();reviewer.setDefaultTimeout(15000);
    reviewer.on('pageerror',e=>errors.push(e.message));
    let retryAt=0;
    reviewer.on('response',response=>{
      if(response.status()!==429)return;
      const header=response.headers()['retry-after'],seconds=header===undefined?60:Number(header);
      const deadline=Number.isFinite(seconds)?Date.now()+seconds*1000:Date.parse(header);
      retryAt=Math.max(retryAt,Number.isFinite(deadline)?deadline:Date.now()+60000);
    });
    issuer.control.subject=subject;
    await reviewer.goto(new URL('/workspace',page.url()).href);
    await reviewer.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    const navigation=reviewer.getByRole('navigation',{name:'Main navigation',exact:true});
    const retry=reviewer.getByRole('button',{name:'Retry workspace',exact:true});
    await navigation.or(retry).first().waitFor();
    if(retryAt&&await retry.isVisible()){
      await wait(Math.max(0,retryAt-Date.now())+250);
      await retry.click();
      await navigation.waitFor();
    }
    await navigate(reviewer);
    issuer.control.subject=previous;
    await work(reviewer);assert.deepEqual(errors,[]);
  }finally{issuer.control.subject=previous;await context.close();}
}
