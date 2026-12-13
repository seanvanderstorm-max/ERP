import {writeSyntheticEvidence} from './helpers/synthetic-evidence.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {writeFile} from 'node:fs/promises';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest} from './helpers/principals.js';
import {createApp} from '../src/http/app.js';
import {createRecord,editRecord} from '../src/commands/receipt.js';
import {databaseEnvironment} from '../src/config.js';
import {verifyRestore} from '../scripts/verify-restore.js';
import {cashShadowFixture} from './helpers/cash-shadow-fixture.js';
import {openingCommand as command,openingRead as read} from '../src/openings/service.js';
import {openingManifest} from '../src/openings/manifest.js';
import {withScope} from '../src/db/scope.js';
process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';process.env.ROOF_CASH_SHADOW_POSTING='synthetic_only';

const shift=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
async function fixture(db:any,postShadow=true){
 const f=await cashShadowFixture(db),policy=await f.prepareShadowPolicy();
 // Shadow activity is dated f.day for f.job.customerId; an opening must be as of an earlier day to avoid overlap.
 const postAll=async()=>{await f.recordPost(policy,f.receiptPin);await f.recordPost(policy,f.applicationPin);await f.recordPost(policy,f.creditApplicationPin);};if(postShadow)await postAll();
 const other=(await createRecord(db.pool,f.ctx,{kind:'customers',key:'opening-other-customer-'+crypto.randomUUID(),payload:{displayName:'Opening second customer'}})).result.record;
 const asOf=shift(f.day,-1);
 const line=(customerId:string,kind:string,cents:string,reference:string,dueDate?:string)=>({customerId,kind,cents,reference,...(dueDate?{dueDate}:{})});
 // Customer A: invoices 100000 + 25000, unapplied credit 5000, unapplied receipt 7000 => AR opening 120000. Customer B: invoice 20000 => 20000. Total 140000.
 const lines=()=>[line(f.job.customerId,'invoice_open','100000','QB-INV-1001',shift(asOf,30)),line(f.job.customerId,'invoice_open','25000','QB-INV-1002'),line(f.job.customerId,'unapplied_credit','5000','QB-CM-2001'),line(f.job.customerId,'unapplied_receipt','7000','QB-PMT-3001'),line(other.id,'invoice_open','20000','QB-INV-1003')];
 const data=(over:any={})=>({title:'Synthetic opening balance declaration',asOf,controlCents:'140000',notes:'Declared from the synthetic QuickBooks A/R aging; QuickBooks remains authoritative',lines:lines(),documents:f.documents,...over});
 const create=(d:any,key='opening-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind:'opening_balance',data:d},key);
 const get=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approve(id:string,revision=1){await command(db.pool,f.writer,'submit',{reason:'Frozen declaration reviewed'},'submit-'+id+'-'+revision,id,revision);const r=await get(id);return command(db.pool,f.reviewer,'accept',{reason:'Independent opening review against the cited evidence',sha256:r.sha256},'accept-'+id+'-'+revision,id,r.revision);}
 return {...f,postAll,shadowPolicy:policy,other,asOf,line,lines,openingData:data,createOpening:create,getOpening:get,approveOpening:approve};
}

test('opening routes are present behind authentication',async()=>{const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:authenticateTest});try{assert.notEqual((await app.inject('/v1/openings')).statusCode,404);assert.equal((await app.inject('/v1/openings')).statusCode,401);assert.equal((await app.inject('/v1/openings/report')).statusCode,401);}finally{await app.close();await db.close();}});

test('declared openings tie exact cents; AR opening is invoices minus unapplied credits; receipts stay separate',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData())).result.record,p=r.packet;
 assert.equal(r.kind,'opening_balance');assert.equal(p.purpose,'synthetic_opening_balance_declaration');assert.equal(p.bookAuthority,'quickbooks');assert.equal(p.postedToLedger,false);assert.equal(p.externallyReconciled,false);assert.equal(p.verified,false);assert.equal(p.delivered,false);assert.equal(p.asOf,f.asOf);
 const a=p.customers.find((c:any)=>c.customerId===f.job.customerId),b=p.customers.find((c:any)=>c.customerId===f.other.id);assert.equal(p.customers.length,2);
 assert.equal(a.invoicesOpenCents,'125000');assert.equal(a.unappliedCreditsCents,'5000');assert.equal(a.unappliedReceiptsCents,'7000');assert.equal(a.arOpeningCents,'120000');assert.equal(b.invoicesOpenCents,'20000');assert.equal(b.arOpeningCents,'20000');assert.equal(b.unappliedReceiptsCents,'0');
 assert.equal(p.totals.arOpeningCents,'140000');assert.equal(p.totals.invoicesOpenCents,'145000');assert.equal(p.totals.unappliedCreditsCents,'5000');assert.equal(p.totals.unappliedReceiptsCents,'7000');
 assert.equal(p.control.declaredCents,'140000');assert.equal(p.control.differenceCents,'0');assert.equal(p.control.matched,true);assert.deepEqual(p.overlap,[]);assert.equal(p.lines.length,5);assert.ok(/^[a-f0-9]{64}$/.test(p.basisSha256));
 assert.equal(a.name.length>0,true);}finally{await db.close();}});

test('declaration input is strictly validated',async()=>{const db=await setupDatabase();try{const f=await fixture(db),d=f.openingData();
 await assert.rejects(f.createOpening({...d,asOf:shift(f.day,40000)}),{code:'OPENING_ASOF'});await assert.rejects(f.createOpening({...d,asOf:'nope'}),{code:'OPENING_ASOF'});
 await assert.rejects(f.createOpening({...d,controlCents:'1.5'}),{code:'INVALID_OPENING'});await assert.rejects(f.createOpening({...d,controlCents:140000}),{code:'INVALID_OPENING'});
 await assert.rejects(f.createOpening({...d,lines:[]}),{code:'INVALID_OPENING'});await assert.rejects(f.createOpening({...d,lines:[f.line(f.job.customerId,'invoice_open','0','X')]}),{code:'INVALID_OPENING'});await assert.rejects(f.createOpening({...d,lines:[f.line(f.job.customerId,'invoice_open','-5','X')]}),{code:'INVALID_OPENING'});await assert.rejects(f.createOpening({...d,lines:[f.line(f.job.customerId,'wire_transfer','5','X')]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.createOpening({...d,lines:[...f.lines(),f.line(f.job.customerId,'invoice_open','1','QB-INV-1001')]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.createOpening({...d,extra:true}),{code:'INVALID_OPENING'});await assert.rejects(f.createOpening({...d,documents:[]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.createOpening({...d,lines:[f.line(crypto.randomUUID(),'invoice_open','5','X')]}),{code:'OPENING_CUSTOMER'});
 await assert.rejects(command(db.pool,f.writer,'create',{kind:'statement',data:d},'bad-kind'),{code:'INVALID_OPENING'});}finally{await db.close();}});

test('a non-zero control difference is saved and reviewed but cannot be accepted',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData({controlCents:'139999'}))).result.record;
 assert.equal(r.packet.control.differenceCents,'1');assert.equal(r.packet.control.matched,false);assert.equal(r.packet.totals.arOpeningCents,'140000');
 await command(db.pool,f.writer,'submit',{reason:'Difference disclosed'},'diff-submit',r.id,1);const cur=await f.getOpening(r.id);
 await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Try to accept',sha256:cur.sha256},'diff-accept',r.id,cur.revision),{code:'OPENING_CONTROL_DIFFERENCE'});assert.equal((await f.getOpening(r.id)).state,'in_review');
 await command(db.pool,f.reviewer,'reject',{reason:'Control does not tie; fix the declared control'},'diff-reject',r.id,cur.revision);const fixed=await command(db.pool,f.writer,'update',{data:f.openingData()},'diff-fix',r.id,cur.revision+1);assert.equal(fixed.result.record.packet.control.matched,true);await f.approveOpening(r.id,fixed.result.record.revision);assert.equal((await f.getOpening(r.id)).state,'accepted');}finally{await db.close();}});

test('activity on or before the as-of date for a declared customer blocks acceptance and is pinned by hash',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData({asOf:f.day,lines:[f.line(f.job.customerId,'invoice_open','13200','QB-INV-1'),f.line(f.other.id,'invoice_open','1','QB-INV-2')],controlCents:'13201'}))).result.record,p=r.packet;
 assert.ok(p.overlap.length>=5);assert.ok(p.overlap.every((o:any)=>o.customerId===f.job.customerId&&/^[a-f0-9]{64}$/.test(o.sha256)&&o.accountingDate<=f.day));assert.ok(new Set(p.overlap.map((o:any)=>o.ledger)).size===2);
 await command(db.pool,f.writer,'submit',{reason:'Overlap disclosed'},'ov-submit',r.id,1);const cur=await f.getOpening(r.id);await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Try',sha256:cur.sha256},'ov-accept',r.id,cur.revision),{code:'OPENING_OVERLAP'});
 // A declared customer with no earlier activity never overlaps even when the as-of date equals the activity date.
 const clean=(await f.createOpening(f.openingData({asOf:f.day,lines:[f.line(f.other.id,'invoice_open','20000','QB-INV-9')],controlCents:'20000'}))).result.record;assert.deepEqual(clean.packet.overlap,[]);}finally{await db.close();}});

test('independent exact-hash review, replay, frozen history and private export',async()=>{const db=await setupDatabase();try{const f=await fixture(db),d=f.openingData(),first=await f.createOpening(d,'same-key'),r=first.result.record;
 const again=await f.createOpening(d,'same-key');assert.equal(again.replayed,true);assert.equal(again.result.record.id,r.id);await assert.rejects(f.createOpening({...d,title:'Different'},'same-key'),{code:'IDEMPOTENCY_CONFLICT'});
 await assert.rejects(read(db.pool,f.writer,'export',{id:r.id}),{code:'OPENING_NOT_ACCEPTED'});
 await command(db.pool,f.writer,'submit',{reason:'Ready'},'submit-1',r.id,1);const cur=await f.getOpening(r.id);await assert.rejects(command(db.pool,f.writer,'accept',{reason:'Self',sha256:cur.sha256},'self',r.id,2),{code:'SEPARATE_REVIEWER_REQUIRED'});await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Wrong',sha256:'0'.repeat(64)},'bad-hash',r.id,2),{code:'PREVIEW_CONFLICT'});
 await command(db.pool,f.reviewer,'accept',{reason:'Independent opening review',sha256:cur.sha256},'accept-1',r.id,2);const acc=await f.getOpening(r.id);assert.equal(acc.state,'accepted');assert.equal(acc.effectiveRevision,3);
 await assert.rejects(command(db.pool,f.writer,'update',{data:{...d,title:'Edited after acceptance'}},'edit-accepted',r.id,3),{code:'OPENING_FROZEN'});await assert.rejects(command(db.pool,f.writer,'void',{reason:'Try'},'void-accepted',r.id,3),{code:'OPENING_FROZEN'});
 const e:any=await read(db.pool,f.writer,'export',{id:r.id});assert.equal(e.declaration.purpose,'synthetic_opening_balance_declaration');assert.equal(e.declaration.bookAuthority,'quickbooks');assert.equal(e.declaration.asOf,f.asOf);assert.equal(e.declaration.declaredOnly,true);assert.equal(e.declaration.verified,false);assert.equal(e.declaration.postedToLedger,false);assert.equal(e.declaration.externallyReconciled,false);assert.equal(e.declaration.delivered,false);assert.equal(e.declaration.preparedBy,f.writer.subject);assert.equal(e.declaration.reviewedBy,f.reviewer.subject);assert.equal(e.declaration.basisSha256,acc.packet.basisSha256);assert.equal(e.declaration.totals.arOpeningCents,'140000');assert.ok(e.declaration.disclosures.length>=5);assert.equal(e.versions.length,3);}finally{await db.close();}});

test('only one declaration may be accepted; replacing it requires an explicit reopen',async()=>{const db=await setupDatabase();try{const f=await fixture(db),a=(await f.createOpening(f.openingData({title:'Opening A'}))).result.record,b=(await f.createOpening(f.openingData({title:'Opening B'}))).result.record;await f.approveOpening(a.id);
 await command(db.pool,f.writer,'submit',{reason:'B ready'},'b-submit',b.id,1);const cb=await f.getOpening(b.id);await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'B',sha256:cb.sha256},'b-accept',b.id,cb.revision),{code:'OPENING_ALREADY_ACCEPTED'});
 const ca=await f.getOpening(a.id);await command(db.pool,f.writer,'revise',{reason:'Replace the declaration with record B'},'a-reopen',a.id,ca.revision);assert.equal((await f.getOpening(a.id)).state,'draft');
 await command(db.pool,f.reviewer,'accept',{reason:'B replaces A',sha256:cb.sha256},'b-accept-2',b.id,cb.revision);assert.equal((await f.getOpening(b.id)).state,'accepted');
 const a2=await f.getOpening(a.id);await command(db.pool,f.writer,'submit',{reason:'A again'},'a-submit-2',a.id,a2.revision);const a3=await f.getOpening(a.id);await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'A again',sha256:a3.sha256},'a-accept-2',a.id,a3.revision),{code:'OPENING_ALREADY_ACCEPTED'});
 const rep:any=await read(db.pool,f.writer,'report');assert.equal(rep.acceptedCount,1);assert.equal(rep.accepted.id,b.id);}finally{await db.close();}});

test('competing acceptances are serialized so exactly one wins',async()=>{const db=await setupDatabase();try{const f=await fixture(db),a=(await f.createOpening(f.openingData({title:'Race A'}))).result.record,b=(await f.createOpening(f.openingData({title:'Race B'}))).result.record;
 for(const r of [a,b])await command(db.pool,f.writer,'submit',{reason:'Ready'},'race-submit-'+r.id,r.id,1);const [ca,cb]=await Promise.all([f.getOpening(a.id),f.getOpening(b.id)]);
 const out=await Promise.allSettled([command(db.pool,f.reviewer,'accept',{reason:'Race A',sha256:ca.sha256},'race-a',a.id,ca.revision),command(db.pool,f.reviewer,'accept',{reason:'Race B',sha256:cb.sha256},'race-b',b.id,cb.revision)]);
 assert.equal(out.filter(o=>o.status==='fulfilled').length,1);const lost=out.find(o=>o.status==='rejected') as PromiseRejectedResult;assert.equal(lost.reason.code,'OPENING_ALREADY_ACCEPTED');
 const n=await withScope(db.owner,f.writer,async c=>(await c.query("SELECT count(*)::int n FROM roof_ops.opening_record WHERE state='accepted'")).rows[0].n);assert.equal(n,1);}finally{await db.close();}});

test('changed customers or shadow activity invalidate the frozen basis',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData())).result.record;
 await editRecord(db.pool,f.ctx,{kind:'customers',id:f.other.id,expectedRevision:f.other.revision,payload:{displayName:'Opening second customer renamed'}});
 await assert.rejects(command(db.pool,f.writer,'submit',{reason:'Stale'},'stale-submit',r.id,1),{code:'OPENING_SOURCES_CHANGED'});
 const fresh=(await f.createOpening(f.openingData())).result.record;assert.notEqual(fresh.packet.basisSha256,r.packet.basisSha256);assert.equal(fresh.packet.customers.find((c:any)=>c.customerId===f.other.id).name,'Opening second customer renamed');}finally{await db.close();}});

test('opening access requires current grants, AR/cash visibility and full branch authority',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData())).result.record;await f.approveOpening(r.id);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'openings:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'export',{id:r.id}),{code:'FORBIDDEN'});await assert.rejects(openingManifest(db.pool,f.writer),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(array_remove(grants,'cash-shadow:read'),'openings:export') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'get',{id:r.id}),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(array_remove(grants,'ar-shadow:read'),'cash-shadow:read') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,f.writer,'get',{id:r.id}),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(array_remove(grants,'openings:write'),'ar-shadow:read') WHERE id=$1",[f.writer.subject]);await assert.rejects(f.createOpening(f.openingData()),{code:'FORBIDDEN'});
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_append(grants,'openings:write') WHERE id=$1",[f.writer.subject]);await assert.rejects(read(db.pool,{...f.writer,branchIds:[]},'list'),{code:'FINANCE_ENTITY_SCOPE'});assert.equal((await read(db.pool,f.writer,'list') as any).records.length,1);}finally{await db.close();}});

test('report shows the accepted declaration, disclosed non-posting, and later overlap is surfaced',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData())).result.record;
 const before:any=await read(db.pool,f.writer,'report');assert.equal(before.acceptedCount,0);assert.equal(before.accepted,null);assert.equal(before.openingBalancesPostedToLedger,false);assert.equal(before.statementsUseOpenings,true);assert.equal(before.purpose,'synthetic_opening_balance_declaration');
 await f.approveOpening(r.id);const rep:any=await read(db.pool,f.writer,'report');assert.equal(rep.acceptedCount,1);assert.equal(rep.accepted.id,r.id);assert.equal(rep.accepted.totals.arOpeningCents,'140000');assert.equal(rep.accepted.control.matched,true);assert.deepEqual(rep.overlapAfterAcceptance,[]);assert.equal(rep.accepted.customers.length,2);}finally{await db.close();}});

test('coherent restore retains accepted and pending declarations and exact command replay',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData({title:'Restore accepted'}),'restore-create')).result.record;await f.approveOpening(r.id);const pending=(await f.createOpening(f.openingData({title:'Restore pending'}),'restore-pending')).result.record;await command(db.pool,f.writer,'submit',{reason:'Pending review survives restore'},'restore-submit',pending.id,1);
 const request:any={kind:'jobs',key:'opening-restore-job',payload:{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'OPENING-REPLAY',name:'Synthetic opening restore replay',state:'draft'}};await createRecord(db.pool,f.ctx,request);
 const result=await verifyRestore({collectionCoverage:{mode:'legacy_not_checked'},context:f.writer,replayContext:f.ctx,request,replaceSyntheticSchema:true});assert.equal(result.openingMatch,true);assert.equal(result.openingRecords,2);assert.equal(result.openingVersions,5);await writeSyntheticEvidence('phase5i-restore-verification.json',JSON.stringify(result,null,2)+'\n');
 const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl);url.pathname='/roof_phase2a_restore';const restored=new Pool({connectionString:url.toString()});try{const replay=await command(restored,f.writer,'create',{kind:'opening_balance',data:f.openingData({title:'Restore accepted'})},'restore-create');assert.equal(replay.replayed,true);assert.equal(replay.result.record.id,r.id);const m=await openingManifest(restored,f.writer);assert.equal(m.records.length,2);assert.equal((await read(restored,f.writer,'get',{id:r.id}) as any).packet.basisSha256,r.packet.basisSha256);}finally{await restored.end();}}finally{await db.close();}});

test('restore verification detects a tampered declared line',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData())).result.record;await f.approveOpening(r.id);
 await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.opening_version SET snapshot=jsonb_set(snapshot,'{packet,customers,0,arOpeningCents}','\"1\"') WHERE record_id=$1 AND number=1",[r.id]));
 await assert.rejects(openingManifest(db.pool,f.writer),{code:'OPENING_INTEGRITY'});}finally{await db.close();}});

test('reopen, revise and void versions carry the frozen packet forward and are verified against the previous version',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.createOpening(f.openingData())).result.record;await f.approveOpening(r.id);
 const cur=await f.getOpening(r.id);await command(db.pool,f.writer,'revise',{reason:'Reopen to replace the declaration'},'carry-revise',r.id,cur.revision);
 const m:any=await openingManifest(db.pool,f.writer);assert.equal(m.versions.length,4);
 const after=await f.getOpening(r.id);await command(db.pool,f.writer,'void',{reason:'Replaced'},'carry-void',r.id,after.revision);await openingManifest(db.pool,f.writer);
 // A reopen version that does not carry the previous packet is refused even when its own basis hash is self-consistent.
 await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.opening_version SET snapshot=jsonb_set(snapshot,'{packet,overlap}','[{\"x\":1}]') WHERE record_id=$1 AND number=3",[r.id]));
 await assert.rejects(openingManifest(db.pool,f.writer),{code:'OPENING_INTEGRITY'});}finally{await db.close();}});

test('reject and void paths keep history, and a reopened declaration can be voided',async()=>{const db=await setupDatabase();try{const f=await fixture(db),a=(await f.createOpening(f.openingData())).result.record;
 await command(db.pool,f.writer,'submit',{reason:'Ready'},'rv-submit',a.id,1);await command(db.pool,f.reviewer,'reject',{reason:'Need a correction'},'rv-reject',a.id,2);let cur=await f.getOpening(a.id);assert.equal(cur.state,'draft');
 await command(db.pool,f.writer,'void',{reason:'Abandoned draft'},'rv-void',a.id,cur.revision);assert.equal((await f.getOpening(a.id)).state,'voided');
 await assert.rejects(command(db.pool,f.writer,'submit',{reason:'No'},'rv-submit-voided',a.id,cur.revision+1),{code:'INVALID_STATE'});
 const b=(await f.createOpening(f.openingData({title:'Replacement'}))).result.record;await f.approveOpening(b.id);cur=await f.getOpening(b.id);assert.equal(cur.state,'accepted');
 await command(db.pool,f.writer,'revise',{reason:'Reopen for replacement'},'rv-reopen',b.id,cur.revision);cur=await f.getOpening(b.id);assert.equal(cur.state,'draft');assert.ok(cur.effectiveRevision);
 await command(db.pool,f.writer,'void',{reason:'Superseded by a later declaration'},'rv-void-b',b.id,cur.revision);assert.equal((await f.getOpening(b.id)).state,'voided');await openingManifest(db.pool,f.writer);}finally{await db.close();}});

test('reference keys are canonical and the as-of date has a lower bound',async()=>{const db=await setupDatabase();try{const f=await fixture(db),d=f.openingData(),c=f.job.customerId;
 for(const ref of ['qb-inv-1001','QB-INV-1001 ','QB-INV -1001','ＱＢ-ＩＮＶ-１００１','QB-INV-1001\u200b'])await assert.rejects(f.createOpening({...d,lines:[...f.lines(),f.line(c,'invoice_open','1',ref)]}),{code:'INVALID_OPENING'},ref);
 await assert.rejects(f.createOpening({...d,lines:[f.line(c,'invoice_open','1','A\u0085B')]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.createOpening({...d,controlCents:'-0'}),{code:'INVALID_OPENING'});await assert.rejects(f.createOpening({...d,asOf:'0001-01-01'}),{code:'OPENING_ASOF'});}finally{await db.close();}});
