import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {analysisFixture} from './helpers/job-analysis.js';
import {laborHours} from '../src/job-costs/labor-hours.js';
test('P9HL Compare estimated labor hours with reviewed job labor allocations',async()=>{
 const db=await setupDatabase();try{const f=await analysisFixture(db),r=await f.read();
 assert.equal(r!.trace!.laborHours.reviewed,null);
 const record=(state:string,unit:string)=>({root:{kind:'allocation',state,packet:{calculation:{accountingDate:'2026-01-01',lines:[{category:'labor',unit,quantity:'2.25'}]}}}});
 const ok=record('accepted','hour');const got=laborHours({budget:{snapshot:{commercial:{assemblies:[{lines:[{category:'labor',unit:'hour',quantity:'4.5'},{category:'labor',unit:'squares',quantity:'700'}]}]}}},records:[{...ok,effective:{snapshot:ok.root,versionId:'edition'}},record('draft','hour'),record('draft','day')]},'2026-01-01');
 assert.deepEqual(got,{estimated:'4.5',reviewed:'2.25',otherUnits:1,pending:1,editions:['edition']});
 }finally{await db.close();}
});