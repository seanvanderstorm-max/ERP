import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {analysisFixture} from './helpers/job-analysis.js';
import {supplementMargin} from '../src/job-costs/supplement-margin.js';
test('P9HM Explain signed supplement price and estimated job margin',async()=>{
 const db=await setupDatabase();try{const f=await analysisFixture(db),r=await f.read();
 assert.equal(r!.trace!.supplementMargin,null);
 const {priceAttribution}=await import('../src/job-costs/supplement-margin.js');const counted={sourceKind:'job_signed_change',sha256:'x',changeId:'a',amountCents:'12000',effectiveDate:f.day};
 const other={...counted,sha256:'y',sourceKind:'claim_amendment',amountCents:'-1000'};
 assert.equal(priceAttribution({changes:[counted,other],excludedDuplicates:[{counted,duplicate:{sourceKind:'claim_amendment'}}]}).supplementCents,'11000');
 }finally{await db.close();}
});