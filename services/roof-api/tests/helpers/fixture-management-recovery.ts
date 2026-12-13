import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {createHash,randomUUID} from 'node:crypto';
import {managementFixture,managementPath,managementPin} from './fixture-management.js';
import {seedManagementAdjustments} from './fixture-management-adjustments.js';
import {verifyRestore} from '../../scripts/verify-restore.js';
import {databaseEnvironment} from '../../src/config.js';
import {withScope} from '../../src/db/scope.js';
import {managementPreservation} from '../../src/management-statements/manifest.js';
import {writeManagement} from '../../src/management-statements/service.js';
import {createRecord} from '../../src/commands/receipt.js';
import {createApp} from '../../src/http/app.js';

export async function verifyManagementRecovery(){
  const f=await managementFixture();let restored:Pool|undefined,app:ReturnType<typeof createApp>|undefined;
  try{
    const {head,action,data,events}=await seedManagementAdjustments(f,'P9EU'),key=randomUUID();
    const response=await f.postManagement(action,data,head,'admin',key);assert.equal(response.statusCode,201,response.body);
    const saved=response.json().event,url=managementPath+'/'+saved.workbookId+'/exports/'+saved.revision+'.json?sha256='+saved.sha256;
    const file=await f.get(url);assert.equal(file.statusCode,200,file.body);
    const csvEvent=events.P9ET!,csvUrl=managementPath+'/'+csvEvent.workbookId+'/exports/'+csvEvent.revision+'.csv?sha256='+csvEvent.sha256;
    const originalCSV=await f.get(csvUrl);assert.equal(originalCSV.statusCode,200);
    const original=await withScope(f.pool,f.admin,c=>managementPreservation(c,f.admin),true);
    assert.ok(original&&original.workbooks.length===1);
    const request={kind:'customers' as const,key:'restore-owner-record',payload:{displayName:'Synthetic management recovery customer'}};
    const created=await createRecord(f.pool,f.admin,request);assert.equal(created.replayed,false);
    const proof=await verifyRestore({context:f.admin,request,replaceSyntheticSchema:true,collectionCoverage:{mode:'legacy_not_checked'}});
    assert.equal(proof.cashMatch,true);
    const config=databaseEnvironment(),connection=new URL(config.databaseUrl);connection.pathname='/'+config.restoreName;
    restored=new Pool({connectionString:connection.href});
    const recovered=await withScope(restored,f.admin,c=>managementPreservation(c,f.admin),true);assert.deepEqual(recovered,original);
    const replay=await writeManagement(restored,f.admin,{action,data,workbook:managementPin(head)},key);
    assert.equal(replay.replayed,true);assert.equal(replay.event!.sha256,saved.sha256);
    app=createApp({pool:restored,authenticate:async()=>f.admin});
    const download=await app.inject({url,headers:{authorization:'synthetic-recovery'}});assert.equal(download.statusCode,200,download.body);
    assert.deepEqual(download.rawPayload,file.rawPayload);
    const csv=await app.inject({url:csvUrl,headers:{authorization:'synthetic-recovery'}});assert.equal(csv.statusCode,200,csv.body);
    assert.deepEqual(csv.rawPayload,originalCSV.rawPayload);assert.equal(createHash('sha256').update(csv.rawPayload).digest('hex'),csvEvent.result.csvSha256);
    assert.equal(createHash('sha256').update(download.rawPayload).digest('hex'),saved.result.jsonSha256);
  }finally{await app?.close();await restored?.end();await f.close();}
}
