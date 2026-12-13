import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const origin='https://erp.seanharris.net',dir='../../artifacts/browser/phase7r';
await fs.mkdir(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const h=await page.request.get(origin+'/health');assert.equal(h.status(),200);const health=await h.json();assert.equal(health.phase,'P7R');assert.equal(health.realDataReady,false);
 const r=await page.request.get(origin+'/ready');assert.equal(r.status(),200);
 assert.equal((await page.request.post(origin+'/v1/bulk/import',{data:{}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/bulk/import-mapped',{data:{}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/bulk/import-reviewed-properties',{data:{}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/bulk/import-reviewed-jobs',{data:{}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/bulk/import-planned-properties',{data:{}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/bulk/import-planned-jobs',{data:{}})).status(),401);
 for(const p of ['/src/JobMultiBatchImport.jsx','/src/lib/job-batch-plan.mjs','/services/roof-api/tests/browser/verify-p7r-multi-jobs.mjs','/services/roof-api/tests/browser/verify-p7r-planned-real-auth.mjs','/src/PropertyMultiBatchImport.jsx','/src/lib/property-batch-plan.mjs','/services/roof-api/tests/browser/verify-p7q-multi-properties.mjs','/services/roof-api/tests/browser/verify-p7q-planned-real-auth.mjs'])assert.equal((await page.request.get(origin+p)).status(),404);
 assert.equal((await page.request.get(origin+'/src/JobCrosswalkImport.jsx')).status(),404);
 assert.equal((await page.request.get(origin+'/src/ImportOverlapReview.jsx')).status(),404);
 assert.equal((await page.request.get(origin+'/src/lib/import-overlap-review.mjs')).status(),404);
 assert.equal((await page.request.get(origin+'/services/roof-api/tests/browser/verify-p7p-overlap-real-auth.mjs')).status(),404);
 assert.equal((await page.request.get(origin+'/services/roof-api/tests/browser/verify-p7o-reviewed-real-auth.mjs')).status(),404);
 assert.equal((await page.request.get(origin+'/services/roof-api/tests/browser/verify-p7o-job-crosswalk-import.mjs')).status(),404);
 assert.equal((await page.request.get(origin+'/v1/workspace-catalog/jobs?limit=500')).status(),401);
 assert.equal((await page.request.get(origin+'/v1/lead-followups?through=2026-11-03&limit=10')).status(),401);
 assert.equal((await page.request.get(origin+'/v1/leads-catalog?limit=500')).status(),401);
 assert.equal((await page.request.post(origin+'/v1/leads-catalog/check',{data:{}})).status(),401);
 assert.equal((await page.request.get(origin+'/v1/workspace-catalog/customers?limit=500')).status(),401);
 assert.equal((await page.request.get(origin+'/v1/workspace-catalog/properties?limit=500')).status(),401);
 assert.equal((await page.request.post(origin+'/v1/workspace-catalog/check',{data:{kinds:['customers','properties','jobs']}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/workspace-search',{data:{kind:'jobs',query:'roof'}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/workspace-search',{data:{kind:'customers',query:'roof'}})).status(),401);
 assert.equal((await page.request.get(origin+'/v1/workspace-search/jobs/10000000-0000-4000-8000-000000000010')).status(),401);
 assert.equal((await page.request.get(origin+'/v1/workspace-search/customers/10000000-0000-4000-8000-000000000010')).status(),401);
 assert.equal((await page.request.get(origin+'/v1/supplement-evidence/queue')).status(),401);
 assert.equal((await page.request.get(origin+'/v1/supplement-evidence?supplementId=10000000-0000-4000-8000-000000000010')).status(),401);
 assert.equal((await page.request.post(origin+'/v1/supplement-evidence',{data:{},headers:{'idempotency-key':'anonymous-evidence-check'}})).status(),401);
 assert.equal((await page.request.get(origin+'/v1/supplements/queue')).status(),401);
 assert.equal((await page.request.get(origin+'/v1/supplements?claimId=10000000-0000-4000-8000-000000000010')).status(),401);
 assert.equal((await page.request.post(origin+'/v1/supplements',{data:{},headers:{'idempotency-key':'anonymous-supplement-check'}})).status(),401);
 assert.equal((await page.request.get(origin+'/v1/claims?jobId=10000000-0000-4000-8000-000000000010')).status(),401);
 assert.equal((await page.request.post(origin+'/v1/claims',{data:{},headers:{'idempotency-key':'anonymous-claim-check'}})).status(),401);
 assert.equal((await page.request.get(origin+'/v1/job-identity-requests?jobId=10000000-0000-4000-8000-000000000010')).status(),401);
 assert.equal((await page.request.post(origin+'/v1/job-identity-requests',{data:{jobId:'10000000-0000-4000-8000-000000000010',jobRevision:1,target:{branchId:'10000000-0000-4000-8000-000000000010',customerId:'10000000-0000-4000-8000-000000000010',propertyId:'10000000-0000-4000-8000-000000000010'},reason:'Protected check'},headers:{'idempotency-key':'anonymous-check'}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/job-identity-requests/10000000-0000-4000-8000-000000000010/apply',{data:{reason:'Protected application check',sha256:'0'.repeat(64)},headers:{'if-match':'1','idempotency-key':'anonymous-apply-check'}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/jobs/10000000-0000-4000-8000-000000000010/documents/10000000-0000-4000-8000-000000000011/versions/10000000-0000-4000-8000-000000000012/rescan',{data:{},headers:{'if-match':'1','idempotency-key':'anonymous-rescan-check'}})).status(),401);
 assert.equal((await page.request.post(origin+'/v1/operating-records/jobs/10000000-0000-4000-8000-000000000010/identity-check',{data:{branchId:'10000000-0000-4000-8000-000000000010',customerId:'10000000-0000-4000-8000-000000000010',propertyId:'10000000-0000-4000-8000-000000000010'},headers:{'if-match':'1'}})).status(),401);
 for(const path of ['/v1/bank-adjustment-shadow','/v1/bank-adjustment-shadow/sources','/v1/bank-adjustment-shadow/settings','/v1/bank-adjustment-shadow/10000000-0000-4000-8000-000000000010','/v1/bank-adjustment-shadow/10000000-0000-4000-8000-000000000010/versions','/v1/bank-adjustment-shadow/10000000-0000-4000-8000-000000000010/export','/v1/bank-adjustments','/v1/bank-adjustments/sources','/v1/bank-adjustments/10000000-0000-4000-8000-000000000010','/v1/bank-adjustments/10000000-0000-4000-8000-000000000010/versions','/v1/bank-adjustments/10000000-0000-4000-8000-000000000010/export','/v1/bank-adjustments/10000000-0000-4000-8000-000000000010/handoff','/v1/bank-reviews','/v1/bank-reviews/sources','/v1/bank-reviews/10000000-0000-4000-8000-000000000010','/v1/bank-reviews/10000000-0000-4000-8000-000000000010/versions','/v1/bank-reviews/10000000-0000-4000-8000-000000000010/export','/v1/bank-preparation','/v1/bank-preparation/sources','/v1/bank-preparation/10000000-0000-4000-8000-000000000010','/v1/bank-preparation/10000000-0000-4000-8000-000000000010/versions','/v1/bank-preparation/10000000-0000-4000-8000-000000000010/export','/v1/supplier-statements','/v1/supplier-statements/sources','/v1/supplier-statements/report'])assert.equal((await page.request.get(origin+path)).status(),401);
 for(const path of ['/services/roof-api/tests/browser/verify-p7n-reviewed-real-auth.mjs','/src/PropertyCrosswalkImport.jsx','/src/JobRelationshipReview.jsx','/src/lib/job-relationship-review.mjs','/services/roof-api/tests/browser/verify-p7m-review-real-auth.mjs','/src/PropertyRelationshipReview.jsx','/src/lib/import-crosswalk.mjs','/services/roof-api/tests/browser/verify-p7l-review-real-auth.mjs','/src/bulk-import/service.ts','/src/bulk-import/http.ts','/tools/jobnimbus/migration-plan.mjs','/tools/jobnimbus/migration-plan-cli.mjs','/src/leads-catalog/service.ts','/src/leads-catalog/http.ts','/tools/Analyze%20JobNimbus%20Relationships.cmd','/tools/Inspect%20JobNimbus%20CSV.cmd','/tools/jobnimbus/csv-inventory.mjs','/tools/jobnimbus/csv-inventory-cli.mjs','/tools/jobnimbus/relationships.mjs','/tools/jobnimbus/reconcile.mjs','/tools/jobnimbus/analyzer.mjs','/src/lead-followups/service.ts','/src/lead-followups/http.ts','/src/workspace-catalog/service.ts','/src/workspace-catalog/http.ts','/src/search/service.ts','/src/search/http.ts','/src/supplements/service.ts','/src/supplements/manifest.ts','/src/bank-adjustment-shadow/service.ts','/src/bank-adjustment-shadow/packet.ts','/src/bank-adjustment-shadow/manifest.ts','/src/bank-adjustments/service.ts','/src/bank-adjustments/packet.ts','/src/bank-adjustments/manifest.ts','/src/bank-adjustments/calculation.ts','/src/bank-reviews/service.ts','/src/bank-reviews/packet.ts','/src/bank-reviews/manifest.ts','/.env','/deploy/verify-preservation.mjs','/docs/rollout/rollout-status.json','/src/vendor-statements/service.ts','/src/bank-preparation/service.ts','/src/bank-preparation/packet.ts','/src/bank-preparation/manifest.ts','/services/roof-api/.local/phase7m-test.env','/docs/rollout/phase7m-browser-verification.json'])assert.equal((await page.request.get(origin+path)).status(),404);
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).waitFor();
 assert.equal(await page.getByText('Browser carried bank review',{exact:true}).count(),0);assert.equal(await page.getByText('Synthetic supplier statement',{exact:true}).count(),0);assert.equal(await page.getByText('Browser bank comparison',{exact:true}).count(),0);assert.equal(await page.getByText('Synthetic bank CSV declaration',{exact:true}).count(),0);
 await page.screenshot({path:dir+'/hosted-workspace-gate.png',animations:'disabled'});
 await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
 await page.waitForURL(url=>url.pathname.startsWith('/dex/'),{timeout:30000});
 assert.equal(new URL(page.url()).origin,origin);const providerSignIn=await page.locator('input[type=password]').isVisible();assert.equal(providerSignIn,true);
 await page.goto(origin+'/demo');await page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('button',{name:'Financials',exact:true}).click();await page.getByRole('heading',{name:'Financials',exact:true}).waitFor();
 await page.screenshot({path:dir+'/hosted-accounting-demo.png',animations:'disabled'});
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:dir+'/hosted-accounting-mobile.png',animations:'disabled'});
 assert.deepEqual(errors,[]);
 const evidence={verifiedAt:new Date().toISOString(),origin,health,readyStatus:r.status(),leadsCatalogAuthenticated:true,workspaceCatalogAuthenticated:true,workspaceSearchAuthenticated:true,evidenceQueueAuthenticated:true,supplementEvidenceAuthenticated:true,supplementQueueAuthenticated:true,supplementRoutesAuthenticated:true,claimRoutesAuthenticated:true,documentRescanRouteAuthenticated:true,jobIdentityApplyRouteAuthenticated:true,bankAdjustmentShadowRoutesAuthenticated:true,bankAdjustmentRoutesAuthenticated:true,bankReviewRoutesAuthenticated:true,bankRoutesAuthenticated:true,supplierRoutesAuthenticated:true,privatePathsDenied:true,workspaceGate:true,providerSignIn,accountingDemoRetained:true,mobileOverflow:false,pageErrors:errors,realUserCredentialsUsed:false};
 await fs.writeFile('../../docs/rollout/phase7r-hosted-browser.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
}finally{await browser.close();}







