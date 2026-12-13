import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {cashCommand} from '../src/cash/service.js';
import {nativeApplication,nativeApplicationCounterparts,nativeApplicationRows} from '../src/claim-collections/collection-native-applications.js';
import {withScope} from '../src/db/scope.js';
import {createNativeCollectionApplication} from './helpers/collection-native-application.js';
import {setupDatabase} from './helpers/database.js';

test('collection matching resolves the exact accepted carrier receipt, invoice and allocation for this job',async()=>{
  const old=process.env.ROOF_AR_SHADOW_POSTING;
  process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
  try{
    const db=await setupDatabase();
    try{
      const f=await createNativeCollectionApplication(db);
      const {job,source}=f;
      const lookup=(fresh:boolean)=>withScope(db.pool,f.writer,c=>nativeApplication(c,job,source,fresh),true);
      const list=()=>withScope(db.pool,f.writer,c=>nativeApplicationRows(c,job,null,25),true);
      const result=await lookup(true);
      assert.deepEqual(result.source,source);
      assert.equal(result.receiptTrace,f.receiptTrace);
      assert.equal(result.applicationReference,f.applicationReference);
      assert.equal(result.invoiceReference,f.invoiceReference);
      assert.equal(result.payerName,'Synthetic carrier');
      assert.equal(result.appliedCents,'9000');
      assert.equal(result.receiptCents,'17500');
      assert.equal(result.sourceStatus,'accepted_preparation');
      assert.equal(result.bankClearanceVerified,false);
      assert.deepEqual(await list(),[result]);
      await withScope(db.pool,f.writer,async c=>{
        const absent={receiptTrace:'unrelated trace',receiptReference:'unrelated receipt',invoiceReference:'unrelated bill'};
        assert.deepEqual(await nativeApplicationCounterparts(c,job,[absent]),[]);
        assert.deepEqual(await nativeApplicationCounterparts(c,job,[]),[]);
        for(const field of ['receiptTrace','receiptReference','invoiceReference']){
          const alias={...absent,[field]:'  '+result[field].toLowerCase()+'  '};
          assert.deepEqual(await nativeApplicationCounterparts(c,job,[alias,alias]),[result]);
        }
        assert.deepEqual(await nativeApplicationRows(c,job,source,25),[]);
        assert.deepEqual(await nativeApplicationRows(c,job,null,25,'homeowner'),[]);
        assert.deepEqual(await nativeApplicationRows(c,{...job,id:randomUUID()},null,25),[]);
        await assert.rejects(nativeApplication(c,{...job,branchId:randomUUID()},source,true),{status:409});
        await assert.rejects(nativeApplication(c,job,{...source,receiptVersionId:randomUUID()},true),{status:409});
      },true);
      await cashCommand(db.pool,f.cash.writer,'revise',{reason:'Review application supporting note'},'collection-native-revise',source.applicationId,3);
      assert.deepEqual(await list(),[]);
      await assert.rejects(lookup(true),{status:409});
      assert.deepEqual(await lookup(false),result);
      await withScope(db.owner,f.writer,c=>c.query(`UPDATE roof_ops.cash_version
        SET snapshot=jsonb_set(snapshot,'{data,amountCents}','"1"') WHERE id=$1`,[source.receiptVersionId]));
      await assert.rejects(lookup(false),{status:503});
    }finally{await db.close();}
  }finally{
    if(old===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;
    else process.env.ROOF_AR_SHADOW_POSTING=old;
  }
});
