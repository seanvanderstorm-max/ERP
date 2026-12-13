import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {operatingGrants,provisionMembership} from '../scripts/provision-identity.js';
import {type RequestContext} from '../src/auth/context.js';
import {type V} from '../src/claims/amendment-base.js';
import {withScope} from '../src/db/scope.js';
import {ApiError} from '../src/domain/errors.js';
import {createApp} from '../src/http/app.js';
import {materialReceiptManifest} from '../src/material-receipts/manifest.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {countIdentity,countQuantities,stockCountPreservation} from '../src/stock/count-journal.js';
import {setupDatabase} from './helpers/database.js';
import {branchAId,branchA2Id,branchBId,tenantAWriter,tenantBWriter} from './helpers/principals.js';

const countData={itemCode:'RIDGE-12',itemName:'Ridge cap shingle',unit:'bundle',location:'Fort Worth yard',bin:'R12',countDate:'2026-01-02',
  sourceReference:'Sheet 001, row 7',ownershipBasis:'Company purchase receipt and supplier consignment sheet cover all stock counted in R12.',
  usable:'12',damaged:'2',quarantined:'0',thirdParty:'5'};
const propose=(data:V=countData,prior?:V)=>({action:'record_count',expectedRevision:prior?.revision??0,expectedSha256:prior?.sha256??null,data,
  reason:prior?'Subsequent signed physical count sheet.':null});
const review=(e:V,decision='accept')=>({action:'review_count',expectedRevision:e.revision,expectedSha256:e.sha256,decision,reason:'Compared the count to the referenced signed count sheet.'});
const base='/v1/branches/'+branchAId+'/stock-counts';
async function fixture(){
  const db=await setupDatabase(),pool=new Pool({connectionString:process.env.DATABASE_URL,max:4});
  const member=async(name:string,ctx:RequestContext,branches:string[],grants:string[])=>{
    const m=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:name,tenantId:ctx.tenantId,entityId:ctx.entityId,
      branchIds:branches,grants,operator:'stock-count-test',reason:'Synthetic warehouse count review'});
    return {...ctx,subject:m.id,branchIds:branches,grants};
  };
  const preparer=await member('stock-preparer',tenantAWriter,[branchAId],[...operatingGrants]),reviewer=await member('stock-reviewer',tenantAWriter,[branchAId],[...operatingGrants]);
  const other=await member('stock-b-writer',tenantBWriter,[branchBId],[...operatingGrants]);
  const users:Record<string,RequestContext>={preparer,reviewer,other,limited:{...preparer,grants:['material-receipts:read']}};
  const app=createApp({pool,authenticate:async auth=>{const ctx=users[auth??''];if(!ctx)throw new ApiError('UNAUTHENTICATED',401,'Sign in');return ctx;}});
  const post=(url:string,payload:V,who='preparer',key:string=randomUUID())=>app.inject({method:'POST',url,headers:{authorization:who,'idempotency-key':key},payload});
  const get=(url:string,who='preparer')=>app.inject({url,headers:{authorization:who}});
  return {db,pool,app,preparer,reviewer,other,post,get,close:async()=>{await app.close();await pool.end();await db.close();}};
}
function saved(r:{statusCode:number;body:string;json:()=>V}){
  assert.equal(r.statusCode,201,r.body);assert.equal(r.json().replayed,false);return r.json().event as V;
}

test('variance deltas use the two accepted physical dates and preserve their original explanations',async()=>{
  const f=await fixture();
  try{
    const first=saved(await f.post(base,propose())),stock=base+'/'+first.stockId,url=stock+'/variance';
    const accept=async(source:V)=>saved(await f.post(stock,review(source),'reviewer'));
    const from=await accept(first),pending=saved(await f.post(stock,propose({...countData,countDate:'2026-01-10',usable:'11.875',damaged:'2.125',thirdParty:'3'},from)));
    const compare=(a:V,b:V,who='preparer')=>f.get(url+'?fromRevision='+a.revision+'&toRevision='+b.revision,who);
    assert.equal((await compare(from,pending)).statusCode,409);
    const to=await accept(pending),result=await compare(from,to);
    assert.equal(result.statusCode,200,result.body);assert.deepEqual(result.json().from,from);assert.deepEqual(result.json().to,to);
    assert.deepEqual(result.json().delta,{physical:'-2',companyOwned:'0',usable:'-0.125',damaged:'0.125',quarantined:'0',thirdParty:'-2'});
    assert.equal(result.json().financialEffect,'none');assert.equal(result.json().explanation,null);assert.equal(result.json().canExplain,true);
    assert.equal((await compare(from,to,'limited')).json().canExplain,false);
    assert.equal((await compare(to,from)).statusCode,409);assert.equal((await compare(to,to)).statusCode,409);
    assert.equal((await f.get(url+'?fromRevision=1.5&toRevision=4')).statusCode,400);
    assert.equal((await f.get(url+'?fromRevision=2&toRevision=90')).statusCode,404);
    const payload={fromRevision:from.revision,toRevision:to.revision,fromSha256:from.sha256,toSha256:to.sha256,reason:'Two bundles of vendor stock were collected. One eighth of a company bundle was damaged.'};
    assert.equal((await f.post(url,payload,'limited')).statusCode,403);
    assert.equal((await f.post(url,{...payload,fromSha256:'a'.repeat(64)})).statusCode,409);
    assert.equal((await f.post(url,{...payload,reason:' '})).statusCode,400);
    const attempts=await Promise.all([f.post(url,payload,'preparer','variance-retry'),f.post(url,payload,'preparer','variance-retry')]);
    assert.deepEqual(attempts.map(r=>r.statusCode).sort(),[200,201]);
    const note=attempts[0]!.json().explanation;
    assert.deepEqual(attempts[1]!.json().explanation,note);assert.equal(note.actor,f.preparer.subject);assert.equal(note.reason,payload.reason);
    assert.equal((await f.post(url,{...payload,reason:'Another narrative'},'preparer','variance-retry')).statusCode,409);
    assert.equal((await f.post(url,payload,'reviewer','variance-duplicate')).statusCode,409);
    const revised=await accept(saved(await f.post(stock,propose({...countData,usable:'14'},to))));
    assert.equal((await compare(from,revised)).json().delta.physical,'2');
    assert.equal((await compare(revised,to)).json().delta.physical,'-4');
    assert.deepEqual((await compare(from,to)).json().explanation,note);assert.equal((await compare(from,to)).json().canExplain,false);
    const third={...payload,fromRevision:revised.revision,fromSha256:revised.sha256};
    const race=await Promise.all([f.post(url,third,'preparer'),f.post(url,third,'reviewer')]);
    assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const max='999999999999.999';
    const large=await accept(saved(await f.post(stock,propose({...countData,countDate:'2026-01-15',usable:max,damaged:max,quarantined:max,thirdParty:max},revised))));
    assert.equal((await compare(from,large)).json().delta.physical,'3999999999980.996');
    const wrongBranch=url.replace(branchAId,branchBId);
    assert.equal((await f.get(wrongBranch+'?fromRevision=2&toRevision=4','other')).statusCode,404);
    assert.equal((await f.post(wrongBranch,payload,'other')).statusCode,404);
    const manifest=await materialReceiptManifest(f.pool,f.preparer);
    assert.equal(manifest.stockVariances?.length,2);assert.equal(manifest.stockVariances?.[0]?.explanation.sha256,note.sha256);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'material-receipts:write') WHERE id=$1",[f.preparer.subject]);
    assert.equal((await f.post(url,payload,'preparer','variance-retry')).statusCode,403);
    await withScope(f.db.owner,f.preparer,c=>c.query("UPDATE roof_ops.stock_count_variance SET reason='altered explanation' WHERE id=$1",[note.id]));
    assert.equal((await compare(from,to)).statusCode,503);
    await assert.rejects(materialReceiptManifest(f.pool,f.preparer),{code:'STOCK_VARIANCE_INTEGRITY'});
  }finally{await f.close();}
});

test('a fresh branch independently accepts absolute counted quantities, preserves earlier cutoffs, and verifies its recovery manifest',async()=>{
  const f=await fixture();
  try{
    const list=async(day='2026-02-01')=>{const r=await f.get(base+'?cutoff='+day);assert.equal(r.statusCode,200,r.body);return r.json();};
    assert.deepEqual((await list()).items,[]);
    const a=saved(await f.post(base,propose())),detail=base+'/'+a.stockId;
    assert.equal(a.status,'pending');assert.deepEqual((await list()).items[0].accepted,null);
    assert.equal((await f.post(detail,review(a))).statusCode,403);
    assert.equal((await f.get(detail)).json().canReview,false);assert.equal((await f.get(detail,'reviewer')).json().canReview,true);
    const original=saved(await f.post(detail,review(a),'reviewer'));
    assert.deepEqual(original.quantities,{physical:'19',companyOwned:'14',usable:'12',damaged:'2',quarantined:'0',thirdParty:'5'});
    assert.equal(original.financialEffect,'none');
    const laterData={...countData,countDate:'2026-01-15',sourceReference:'Sheet 002, row 9',usable:'4.250',damaged:'0',quarantined:'0.125',thirdParty:'1'};
    const second=saved(await f.post(detail,propose(laterData,original)));
    assert.equal(second.data.usable,'4.25');assert.equal((await list()).items[0].accepted.sha256,original.sha256);
    const later=saved(await f.post(detail,review(second),'reviewer'));
    assert.deepEqual(later.quantities,{physical:'5.375',companyOwned:'4.375',usable:'4.25',damaged:'0',quarantined:'0.125',thirdParty:'1'});
    const corrected=saved(await f.post(detail,propose({...countData,usable:'13',sourceReference:'Sheet 001 corrected'},later)));
    const pendingCorrection=(await list()).items[0];
    assert.equal(pendingCorrection.latest.sha256,corrected.sha256);assert.equal(pendingCorrection.latest.status,'pending');
    assert.equal(pendingCorrection.accepted.sha256,later.sha256);assert.equal(pendingCorrection.accepted.quantities.physical,'5.375');
    assert.equal((await list('2026-01-02')).items[0].accepted.sha256,original.sha256);
    const selected=(await f.get(detail)).json();assert.equal(selected.latest.sha256,corrected.sha256);assert.equal(selected.accepted.sha256,later.sha256);
    const selectedEarlier=(await f.get(detail+'?cutoff=2026-01-02&beforeRevision=2')).json();
    assert.equal(selectedEarlier.cutoff,'2026-01-02');assert.equal(selectedEarlier.items.length,1);assert.equal(selectedEarlier.accepted.sha256,original.sha256);
    assert.equal((await f.get(detail+'?cutoff=2026-01-01')).json().accepted,null);
    const acceptedCorrection=saved(await f.post(detail,review(corrected),'reviewer'));
    assert.equal((await list('2026-01-01')).items.length,0);assert.equal((await list('2026-01-02')).items[0].accepted.sha256,acceptedCorrection.sha256);
    assert.equal((await list()).items[0].accepted.sha256,later.sha256);assert.deepEqual((await f.get(detail+'/revisions/2')).json().event,original);
    const zero=saved(await f.post(detail,propose({...laterData,countDate:'2026-01-20',usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'},acceptedCorrection)));
    const returned=saved(await f.post(detail,review(zero,'return'),'reviewer'));
    assert.equal((await list()).items[0].latest.status,'returned');assert.equal((await list()).items[0].accepted.sha256,later.sha256);
    const counted=saved(await f.post(detail,propose({...zero.data,sourceReference:'Warehouse verified empty, sheet 004'},returned)));
    saved(await f.post(detail,review(counted),'reviewer'));
    assert.equal((await list()).items[0].accepted.quantities.physical,'0');
    const history=(await f.get(detail)).json();assert.equal(history.items.length,10);assert.equal(history.items.at(-1).sha256,a.sha256);
    const manifest=await materialReceiptManifest(f.pool,f.preparer);
    assert.equal(manifest.stockCounts?.length,10);assert.equal(manifest.stockCounts?.[0]?.event.sha256,a.sha256);
    assert.deepEqual(manifest.records,[]);assert.deepEqual(manifest.versions,[]);assert.deepEqual(manifest.commands,[]);
    const limited={...f.preparer,grants:['material-receipts:read']};
    assert.deepEqual(await withScope(f.pool,limited,c=>stockCountPreservation(c,limited),true),[]);
    await withScope(f.db.owner,f.preparer,c=>c.query("UPDATE roof_ops.stock_count_event SET request_sha256=repeat('f',64) WHERE id=$1",[a.id]));
    assert.equal((await f.get(detail)).statusCode,503);
    await assert.rejects(materialReceiptManifest(f.pool,f.preparer),{code:'STOCK_COUNT_INTEGRITY'});
  }finally{await f.close();}
});

test('branch stock identities, request keys, concurrent decisions, decimal precision and current permissions are enforced',async()=>{
  const f=await fixture();
  try{
    const first=propose();
    assert.equal((await f.get(base+'?cutoff=2026-01-01','nobody')).statusCode,401);
    assert.equal((await f.post(base,first,'limited')).statusCode,403);
    assert.equal((await f.get(base.replace(branchAId,branchA2Id)+'?cutoff=2026-01-02')).statusCode,403);
    for(const bad of [{usable:'0.0001'},{damaged:'-1'},{thirdParty:5},{quarantined:'01'},{countDate:'2026-02-30'},{countDate:'9999-01-01'},
      {sourceReference:' '},{ownershipBasis:''},{unit:''},{bin:''},{usable:'1000000000000'},{inTransit:'10'}])
      assert.equal((await f.post(base,propose({...countData,...bad}))).statusCode,400,JSON.stringify(bad));
    const replies=await Promise.all([f.post(base,first,'preparer','new-stock'),f.post(base,first,'preparer','new-stock')]);
    assert.deepEqual(replies.map(r=>r.statusCode).sort(),[200,201]);const a=replies[0]!.json().event,detail=base+'/'+a.stockId;
    assert.equal((await f.post(base,propose({...countData,usable:'13'}),'preparer','new-stock')).statusCode,409);
    assert.equal((await f.post(base,propose({...countData,itemCode:'ridge-12',location:'Fort   Worth yard',unit:'BUNDLE',bin:'r12'}))).statusCode,409);
    assert.equal((await f.post(detail,propose(countData,a))).statusCode,409);
    const decisions=await Promise.all([f.post(detail,review(a),'reviewer','decision-a'),f.post(detail,review(a,'return'),'reviewer','decision-b')]);
    assert.deepEqual(decisions.map(r=>r.statusCode).sort(),[201,409]);const accepted=decisions.find(r=>r.statusCode===201)!.json().event;
    const retry=await f.post(detail,accepted.status==='accepted'?review(a):review(a,'return'),'reviewer',accepted.status==='accepted'?'decision-a':'decision-b');
    assert.equal(retry.statusCode,200);assert.equal(retry.json().event.sha256,accepted.sha256);
    assert.equal((await f.post(detail,propose({...countData,bin:'R13'},accepted))).statusCode,409);
    assert.equal((await f.post(detail,propose(countData,a))).statusCode,409);
    for(const d of [{bin:null},{unit:'each'},{location:'Arlington store'}])saved(await f.post(base,propose({...countData,...d})));
    assert.equal((await f.get(base+'?cutoff=2026-02-01')).json().items.length,4);
    assert.equal((await f.get(detail.replace(branchAId,branchBId),'other')).statusCode,404);
    assert.equal((await f.get(base.replace(branchAId,branchBId)+'?cutoff=2026-02-01','other')).json().items.length,0);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'material-receipts:read') WHERE id=$1",[f.preparer.subject]);
    assert.equal((await f.get(detail+'/revisions/1')).statusCode,403);assert.equal((await f.post(base,first,'preparer','new-stock')).statusCode,403);
    assert.equal((await f.get(base+'?cutoff=2026-02-01')).statusCode,403);
  }finally{await f.close();}
});

test('the recount queue applies an exact threshold for the chosen unit, bucket and cutoff',async()=>{
  const f=await fixture();
  try{
    const queue='/v1/branches/'+branchAId+'/stock-recounts/queue';
    const filters='?cutoff=2026-01-15&unit=%20BUNDLE%20&bucket=usable&threshold=0.125';
    const read=async(query=filters,who='preparer')=>{const r=await f.get(queue+query,who);assert.equal(r.statusCode,200,r.body);return r.json();};
    const first=saved(await f.post(base,propose())),stock=base+'/'+first.stockId;
    const accept=async(path:string,e:V)=>saved(await f.post(path,review(e),'reviewer'));
    const original=await accept(stock,first);
    assert.deepEqual((await read()).items,[]);
    const earlier=await accept(stock,saved(await f.post(stock,propose({...countData,usable:'12.125'},original))));
    assert.deepEqual((await read()).items,[]); // A correction to a single observation day is still one count day.
    const latest=await accept(stock,saved(await f.post(stock,propose({...countData,countDate:'2026-01-15',damaged:'2.125'},earlier))));
    const pending=saved(await f.post(stock,propose({...countData,countDate:'2026-01-15',usable:'22'},latest)));
    const other=saved(await f.post(base,propose({...countData,unit:'roll'}))),otherPath=base+'/'+other.stockId;
    const otherFrom=await accept(otherPath,other);
    await accept(otherPath,saved(await f.post(otherPath,propose({...other.data,countDate:'2026-01-15',usable:'55'},otherFrom))));
    const match=await read();assert.deepEqual(match.criterion,{unit:'bundle',bucket:'usable',threshold:'0.125'});
    assert.equal(match.items.length,1);assert.equal(match.items[0].from.sha256,earlier.sha256);assert.equal(match.items[0].to.sha256,latest.sha256);
    assert.equal(match.items[0].matchedDelta,'-0.125');assert.equal(match.items[0].delta.physical,'0');assert.equal(match.financialEffect,'none');
    assert.deepEqual((await read(filters.replace('=usable','=physical'))).items,[]);
    assert.deepEqual((await read(filters.replace('=0.125','=0.126'))).items,[]);
    assert.equal((await read(filters.replace('=usable','=damaged'))).items[0].matchedDelta,'0.125');
    assert.equal((await read(filters.replace('%20BUNDLE%20','roll'))).items[0].matchedDelta,'43');
    assert.deepEqual((await read(filters.replace('2026-01-15','2026-01-14'))).items,[]);
    const corrected=await accept(stock,pending);
    assert.equal((await read()).items[0].to.sha256,corrected.sha256);assert.equal((await read()).items[0].matchedDelta,'9.875');
    for(const query of [filters.replace('0.125','0.000'),filters.replace('0.125','0.1234'),filters.replace('=usable','=cost'),filters+'&limit=101',filters.replace('2026-01-15','2099-01-15')])
      assert.equal((await f.get(queue+query)).statusCode,400);
    assert.equal((await f.get(queue+filters,'nobody')).statusCode,401);
    assert.equal((await f.get(queue.replace(branchAId,branchA2Id)+filters)).statusCode,403);
    assert.deepEqual((await f.get(queue.replace(branchAId,branchBId)+filters,'other')).json().items,[]);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'material-receipts:read') WHERE id=$1",[f.preparer.subject]);
    assert.equal((await f.get(queue+filters)).statusCode,403);
  }finally{await f.close();}
});

test('the branch register and recount queue reach counted stock keys beyond row 2000 using bounded cursors',async()=>{
  const f=await fixture();
  try{
    const events=Array.from({length:2002},(_,i)=>{
      const stockId='cccc0000-0000-4000-8000-'+String(i+1).padStart(12,'0'),data={...countData,itemCode:'S-'+i};
      const e={id:stockId,stockId,branchId:branchAId,revision:1,previousSha256:null,actor:f.preparer.subject,createdAt:new Date().toISOString(),
        status:'pending',action:'record_count',data,reason:null,quantities:countQuantities(data),financialEffect:'none'};
      return {e,key:countIdentity(data),sha:proposalHash(e),cmd:proposalHash({branchId:branchAId,stockId:null,...propose(data)})};
    });
    await withScope(f.db.owner,f.preparer,c=>c.query(`INSERT INTO roof_ops.stock_count_event(tenant_id,entity_id,branch_id,stock_id,id,revision,key_sha256,count_date,actor,event,event_sha256,request_key,request_sha256)
      SELECT $1,$2,$3,(v#>>'{e,id}')::uuid,(v#>>'{e,id}')::uuid,1,v->>'key',$4::date,$5,v->'e',v->>'sha',v#>>'{e,id}',v->>'cmd' FROM jsonb_array_elements($6::jsonb) v`,
      [f.preparer.tenantId,f.preparer.entityId,branchAId,countData.countDate,f.preparer.subject,JSON.stringify(events)]));
    const page=await f.get(base+'?cutoff=2026-01-02&afterId='+events[1999]!.e.stockId+'&limit=1');
    assert.equal(page.statusCode,200,page.body);assert.equal(page.json().nextAfterId,events[2000]!.e.stockId);assert.equal(page.json().items[0].latest.data.itemCode,'S-2000');
    const end=await f.get(base+'?cutoff=2026-01-02&afterId='+page.json().nextAfterId+'&limit=1');
    assert.equal(end.json().nextAfterId,null);assert.equal(end.json().items[0].latest.data.itemCode,'S-2001');
    const last=events[2001]!,detail=base+'/'+last.e.stockId;
    const first=saved(await f.post(detail,review({...last.e,sha256:last.sha}),'reviewer'));
    const later=saved(await f.post(detail,propose({...last.e.data,countDate:'2026-01-15',usable:'11'},first)));
    saved(await f.post(detail,review(later),'reviewer'));
    const queue='/v1/branches/'+branchAId+'/stock-recounts/queue?cutoff=2026-01-15&unit=bundle&bucket=usable&threshold=1.000&limit=1&afterId=';
    const skip=await f.get(queue+events[1999]!.e.stockId);
    assert.deepEqual(skip.json().items,[]);assert.equal(skip.json().nextAfterId,events[2000]!.e.stockId);
    const found=await f.get(queue+skip.json().nextAfterId);assert.equal(found.statusCode,200,found.body);
    assert.equal(found.json().items[0].stockId,last.e.stockId);assert.equal(found.json().criterion.threshold,'1');
    assert.equal(found.json().items[0].matchedDelta,'-1');assert.equal(found.json().nextAfterId,null);
  }finally{await f.close();}
});
