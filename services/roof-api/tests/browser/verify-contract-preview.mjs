import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const {chromium}=await import('file:///C:/Users/Sean/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const origin='http://127.0.0.1:8787';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
 await page.getByLabel('Username',{exact:true}).fill('admin');await page.getByLabel('Password',{exact:true}).fill('admin');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});
 await nav.getByRole('button',{name:'Customers',exact:true}).click();
 const customers=await page.locator('.protected-records article').count();assert.ok(customers>=1);
 await nav.getByRole('button',{name:'Contracts',exact:true}).click();await page.getByRole('heading',{name:'No contracts yet',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Record contract',exact:true}).isDisabled(),true);
 const existingJobs=(await (await page.request.get(origin+'/v1/operating-records/jobs')).json()).records.length;assert.ok(existingJobs>=1);
 const health=await (await page.request.get(origin+'/health')).json();const ready=await page.request.get(origin+'/ready');assert.equal(ready.status(),200);assert.equal(health.phase,'P2F');
 await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).waitFor();
 await page.goto(origin+'/demo');await page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('button',{name:'Financials',exact:true}).click();await page.getByRole('heading',{name:'Financials',exact:true}).waitFor();
 await fs.writeFile('../../docs/rollout/phase2f-preview-login.json',JSON.stringify({verifiedAt:new Date().toISOString(),workspaceUrl:origin+'/workspace',accountingUrl:origin+'/demo',adminLoginPassed:true,contractsAvailable:true,creationRequiresExecutedDelivery:true,existingCustomers:customers,existingJobs,healthPhase:health.phase,readyStatus:ready.status(),logoutPassed:true,accountingScreensRetained:true,previewBusinessFixturesInserted:0},null,2)+'\n');
 console.log('Preview admin login, retained customers, contract readiness gate, logout and accounting passed.');
} finally {await browser.close();}
