import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {claimsManifest} from '../src/claims/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('whole matches and split reconciliations draw on the same exact-cent source capacities and restore them once',async()=>{
  const f=await manualClaimFixture();
  try {
    const path='/scope-matches',input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,estimateDate:f.day,sourceReference:'Roof scope'};
    const line=(code:string,amountCents:string)=>({code,amountCents,description:code});
    const c=await f.post('/carrier-estimate',{...input,lines:[line('C','1500'),line('D','150')]});
    const r=await f.post('/contractor-scope',{...input,lines:[line('R1','800'),line('R2','1000'),line('R3','10')]});
    assert.equal(c.statusCode,201,c.body);assert.equal(r.statusCode,201,r.body);
    const grants={carrierSha256:c.json().event.sha256,contractorSha256:r.json().event.sha256};
    const state=async()=>(await f.get(path+'/splits','reader')).json();
    const pos=(s:{carrierCandidates:any[];contractorCandidates:any[]})=>Object.fromEntries([...s.carrierCandidates,...s.contractorCandidates].map(i=>[i.key,[i.usedCents,i.remainingCents]]));
    function head(s:{revision:number;sha256:string|null}){return {expectedRevision:s.revision,expectedSha256:s.sha256};}
    const part=(contractorKey:string,carrierCents:string,contractorCents:string)=>({contractorKey,carrierCents,contractorCents});
    const initial=await state();
    assert.deepEqual(pos(initial).C,['0','1500']);
    const body={action:'split',...head(initial),...grants,carrierKey:'C',allocations:[part('R2','300','200'),part('R1','600','500')],basis:'Two distinct components on the contractor sheet'};
    for(const allocations of [[part('R1','1','0')],[part('R1','1','1'),part('R1','2','1')],[part('R1','1.001','1')]]){
      assert.equal((await f.post(path,{...body,allocations})).statusCode,400);
    }
    assert.equal((await f.post(path,body,randomUUID(),'reader')).statusCode,403);
    const key=randomUUID(),save=await f.post(path,body,key);assert.equal(save.statusCode,201,save.body);
    const first=save.json().event;
    assert.deepEqual([first.carrierTotalCents,first.contractorTotalCents,first.differenceCents],['900','700','-200']);
    assert.deepEqual(first.allocations.map((a:{contractor:{key:string}})=>a.contractor.key),['R1','R2']);
    assert.equal((await f.post(path,{...body,allocations:[...body.allocations].reverse()},key)).statusCode,200);
    const after=await state();assert.equal(after.splits.length,1);
    assert.deepEqual(pos(after),{C:['900','600'],D:['0','150'],R1:['500','300'],R2:['200','800'],R3:['0','10']});
    const whole=(await f.get(path)).json();
    assert.deepEqual(whole.carrierCandidates.map((x:{key:string})=>x.key),['D']);assert.deepEqual(whole.contractorCandidates.map((x:{key:string})=>x.key),['R3']);
    for(const allocations of [[part('R2','601','10')],[part('R1','1','301')],[part('R3','10','5'),part('R2','591','5')]]){
      const rejected=await f.post(path,{...body,...head(after),allocations});assert.equal(rejected.statusCode,409,rejected.body);
    }
    const full=await f.post(path,{action:'match',...head(after),...grants,carrierKey:'D',contractorKey:'R3',basis:'Entire sources match'});
    assert.equal(full.statusCode,201,full.body);
    const also=await state();assert.deepEqual(pos(also).D,['150','0']);assert.deepEqual(pos(also).R3,['10','0']);
    assert.equal((await f.post(path,{...body,...head(also),allocations:[part('R3','1','1')]})).statusCode,409);
    const run={...body,...head(also),allocations:[part('R1','600','300')]};
    const contenders=await Promise.all([f.post(path,run),f.post(path,{...run,basis:'Competing remaining amount'})]);
    assert.deepEqual(contenders.map(x=>x.statusCode).sort(),[201,409]);const used=await state();
    assert.deepEqual(pos(used).C,['1500','0']);
    const voidBody={action:'withdraw',...head(used),matchId:first.id,basis:'Source split was documented against the wrong work'},withdrawKey=randomUUID();
    const reversal=await f.post(path,voidBody,withdrawKey);assert.equal(reversal.statusCode,201,reversal.body);
    assert.equal((await f.post(path,voidBody,withdrawKey)).statusCode,200);
    const recovered=await state();
    assert.deepEqual([pos(recovered).C,pos(recovered).R1,pos(recovered).R2],[['600','900'],['300','500'],['0','1000']]);
    const history=(await f.get(path+'/splits/history','reader')).json().items;
    assert.equal(history.length,2);assert.deepEqual(history.map((x:{status:string})=>x.status),['active','withdrawn']);
    const edited=await f.post('/carrier-estimate',{...input,expectedRevision:1,expectedSha256:grants.carrierSha256,lines:[line('C','1600'),line('D','150')]});
    assert.equal(edited.statusCode,201,edited.body);
    assert.equal((await state()).splits.length,0);assert.deepEqual(pos(await state()).C,['0','1600']);
    assert.equal((await f.get(path+'/splits/history','reader')).json().items[0].status,'stale');
    assert.deepEqual((await claimsManifest(f.db.pool,f.writer)).scopeMatches?.map(x=>x.event.action),['split','match','split','withdraw']);
  } finally {await f.close();}
});
