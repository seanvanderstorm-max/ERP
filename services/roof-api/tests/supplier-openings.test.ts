import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {shadowFixture} from './helpers/shadow-fixture.js';
import {openingCommand as command,openingRead as read} from '../src/openings/service.js';
import {openingManifest} from '../src/openings/manifest.js';
import {acceptedDeclaration} from '../src/statements/opening.js';
import {withScope} from '../src/db/scope.js';
import {supplierOverlap} from '../src/openings/supplier.js';
process.env.ROOF_SHADOW_POSTING='synthetic_only';

const shift=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
async function fixture(db:any){const f=await shadowFixture(db),vendorId=f.vendor.id,day=f.sourceData.accountingDate,asOf=shift(day,-1);
 const line=(kind:string,cents:string,reference:string,extra:any={})=>({vendorId,kind,cents,reference,...extra});
 // Bills 50,000 + 2,500, vendor credit 1,500 => AP opening 51,000; a 800 prepayment stays separate.
 const lines=()=>[line('bill_open','50000','QB-BILL-1',{dueDate:shift(asOf,30)}),line('bill_open','2500','QB-BILL-2'),line('vendor_credit','1500','QB-VC-1'),line('vendor_prepayment','800','QB-PRE-1')];
 const data=(over:any={})=>({title:'Synthetic supplier opening declaration',asOf,controlCents:'51000',notes:'Declared from the synthetic QuickBooks A/P aging; QuickBooks remains authoritative',lines:lines(),documents:f.documents,...over});
 const create=(d:any,key='sup-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind:'supplier_opening',data:d},key);
 const get=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approve(id:string,revision=1){await command(db.pool,f.writer,'submit',{reason:'Frozen supplier declaration reviewed'},'sup-submit-'+id+'-'+revision,id,revision);const r=await get(id);return command(db.pool,f.reviewer,'accept',{reason:'Independent supplier opening review against the cited A/P evidence',sha256:r.sha256},'sup-accept-'+id+'-'+revision,id,r.revision);}
 async function postAp(){const e=(await f.createShadow('entry',f.entryData,'ap-entry')).result.record;await f.approveShadow(e.id,1,'ap-entry');return f.postShadow(e.id);}
 return {...f,vendorId,day,asOf,line,lines,data,create,get,approve,postAp};}

test('supplier openings tie exact cents: AP opening is open bills minus vendor credits; prepayments stay separate',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.create(f.data())).result.record,p=r.packet;
 assert.equal(r.kind,'supplier_opening');assert.equal(p.purpose,'synthetic_supplier_opening_declaration');assert.equal(p.statementsUseOpenings,false);assert.equal(p.postedToLedger,false);assert.equal(p.verified,false);assert.equal(p.customers,undefined);
 const v=p.vendors[0];assert.equal(p.vendors.length,1);assert.equal(v.vendorId,f.vendorId);assert.ok(v.name);assert.equal(v.billsOpenCents,'52500');assert.equal(v.vendorCreditsCents,'1500');assert.equal(v.prepaymentsCents,'800');assert.equal(v.apOpeningCents,'51000');
 assert.deepEqual(p.control,{declaredCents:'51000',apOpeningCents:'51000',differenceCents:'0',matched:true});assert.deepEqual(p.overlap,[]);assert.equal(p.lines.length,4);
 await f.approve(r.id);const e:any=await read(db.pool,f.writer,'export',{id:r.id});assert.equal(e.declaration.vendors[0].apOpeningCents,'51000');assert.equal(e.declaration.customers,undefined);assert.equal(e.declaration.statementsUseOpenings,false);assert.ok(e.declaration.disclosures.some((d:string)=>/A\/P/.test(d)));}finally{await db.close();}});

test('supplier lines are strictly validated against active vendors and supplier line kinds',async()=>{const db=await setupDatabase();try{const f=await fixture(db),d=f.data();
 await assert.rejects(f.create({...d,lines:[{customerId:f.vendorId,kind:'bill_open',cents:'5',reference:'X'}]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.create({...d,lines:[f.line('invoice_open','5','X')]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.create({...d,lines:[f.line('vendor_credit','5','X',{dueDate:f.asOf})]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.create({...d,lines:[...f.lines(),f.line('bill_open','1','qb-bill-1')]}),{code:'INVALID_OPENING'});
 await assert.rejects(f.create({...d,lines:[{vendorId:crypto.randomUUID(),kind:'bill_open',cents:'5',reference:'X'}],controlCents:'5'}),{code:'OPENING_VENDOR'});
 const diff=(await f.create(f.data({controlCents:'50999'}))).result.record;assert.equal(diff.packet.control.differenceCents,'1');await command(db.pool,f.writer,'submit',{reason:'Difference disclosed'},'sup-diff-submit',diff.id,1);const cur=await f.get(diff.id);
 await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Try',sha256:cur.sha256},'sup-diff-accept',diff.id,cur.revision),{code:'OPENING_CONTROL_DIFFERENCE'});}finally{await db.close();}});

test('AP shadow activity on or before the as-of date for a declared vendor blocks acceptance',async()=>{const db=await setupDatabase();try{const f=await fixture(db);await f.postAp();
 const blocked=(await f.create(f.data({asOf:f.day}))).result.record;assert.ok(blocked.packet.overlap.length>=1);assert.ok(blocked.packet.overlap.every((o:any)=>o.ledger==='ap'&&o.vendorId===f.vendorId&&o.accountingDate<=f.day&&/^[a-f0-9]{64}$/.test(o.sha256)));
 await command(db.pool,f.writer,'submit',{reason:'Overlap disclosed'},'sup-ov-submit',blocked.id,1);const cur=await f.get(blocked.id);await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Try',sha256:cur.sha256},'sup-ov-accept',blocked.id,cur.revision),{code:'OPENING_OVERLAP'});
 const earlier=(await f.create(f.data())).result.record;assert.deepEqual(earlier.packet.overlap,[]);await f.approve(earlier.id);assert.equal((await f.get(earlier.id)).state,'accepted');}finally{await db.close();}});

test('one accepted declaration per kind: a supplier declaration never displaces or feeds the customer one',async()=>{const db=await setupDatabase();try{const f=await fixture(db);
 const ar=(await command(db.pool,f.writer,'create',{kind:'opening_balance',data:{title:'Customer openings',asOf:f.asOf,controlCents:'10000',notes:'Synthetic',lines:[{customerId:f.job.customerId,kind:'invoice_open',cents:'10000',reference:'QB-INV-1'}],documents:f.documents}},'ar-1')).result.record;
 await command(db.pool,f.writer,'submit',{reason:'Ready'},'ar-submit',ar.id,1);const arCur=await f.get(ar.id);await command(db.pool,f.reviewer,'accept',{reason:'Independent customer review',sha256:arCur.sha256},'ar-accept',ar.id,arCur.revision);
 assert.equal(await withScope(db.pool,f.writer,c=>acceptedDeclaration(c)).then(d=>d?.packet.purpose),'synthetic_opening_balance_declaration');
 const a=(await f.create(f.data())).result.record;await f.approve(a.id);assert.equal((await f.get(a.id)).state,'accepted');assert.equal((await f.get(ar.id)).state,'accepted');
 const decl:any=await withScope(db.pool,f.writer,c=>acceptedDeclaration(c));assert.equal(decl.packet.purpose,'synthetic_opening_balance_declaration');assert.ok(decl.packet.customers);
 const b=(await f.create(f.data({title:'Replacement supplier declaration'}))).result.record;await command(db.pool,f.writer,'submit',{reason:'Ready'},'sup-b-submit',b.id,1);const bc=await f.get(b.id);
 await assert.rejects(command(db.pool,f.reviewer,'accept',{reason:'Second supplier acceptance',sha256:bc.sha256},'sup-b-accept',b.id,bc.revision),{code:'OPENING_ALREADY_ACCEPTED'});
 const rep:any=await read(db.pool,f.writer,'report');assert.equal(rep.acceptedCount,1);assert.equal(rep.accepted.id,ar.id);assert.equal(rep.supplier.acceptedCount,1);assert.equal(rep.supplier.accepted.id,a.id);assert.equal(rep.supplier.accepted.totals.apOpeningCents,'51000');assert.equal(rep.supplier.usedByStatements,false);
 await openingManifest(db.pool,f.writer);}finally{await db.close();}});

test('supplier declarations need AP visibility; viewers without it see only customer declarations',async()=>{const db=await setupDatabase();try{const f=await fixture(db),a=(await f.create(f.data())).result.record;
 const ar=(await command(db.pool,f.writer,'create',{kind:'opening_balance',data:{title:'Customer openings',asOf:f.asOf,controlCents:'10000',notes:'Synthetic',lines:[{customerId:f.job.customerId,kind:'invoice_open',cents:'10000',reference:'QB-INV-1'}],documents:f.documents}},'ar-vis')).result.record;
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'shadow:read') WHERE id=$1",[f.writer.subject]);
 await assert.rejects(f.get(a.id),{code:'FORBIDDEN'});await assert.rejects(command(db.pool,f.writer,'void',{reason:'Probe'},'probe-void',a.id,99),{code:'FORBIDDEN'});await assert.rejects(f.create(f.data({title:'Blocked'})),{code:'FORBIDDEN'});
 const list:any=await read(db.pool,f.writer,'list');assert.deepEqual(list.records.map((r:any)=>r.id),[ar.id]);const src:any=await read(db.pool,f.writer,'sources');assert.deepEqual(src.vendors,[]);assert.ok(src.customers.length>0);
 const rep:any=await read(db.pool,f.writer,'report');assert.equal(rep.supplier,null);assert.ok(rep.records.every((r:any)=>r.kind==='opening_balance'));
 await assert.rejects(openingManifest(db.pool,f.writer),{code:'FORBIDDEN'});}finally{await db.close();}});

test('recovery recomputes supplier figures and detects tampering',async()=>{const db=await setupDatabase();try{const f=await fixture(db),r=(await f.create(f.data())).result.record;await f.approve(r.id);
 const m:any=await openingManifest(db.pool,f.writer);assert.equal(m.records.length,1);assert.equal(m.versions.length,3);
 await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.opening_version SET snapshot=jsonb_set(snapshot,'{packet,vendors,0,apOpeningCents}','\"1\"') WHERE record_id=$1 AND number=1",[r.id]));
 await assert.rejects(openingManifest(db.pool,f.writer),{code:'OPENING_INTEGRITY'});}finally{await db.close();}});

test('pure rule: a dated AP journal whose vendor cannot be resolved is surfaced, never silently skipped',()=>{const j=(id:string,date:string,rows:any[],target:string|null=null)=>({id,kind:target?'reversal':'entry',target_id:target,sha256:'h'+id,created_at:'2026-01-01',payload:{accountingDate:date,rows}});
 const out=supplierOverlap(new Set(['v1']),'2026-01-10',{rows:[j('a','2026-01-10',[{vendorId:'v1'}]),j('b','2026-01-05',[{vendorId:'v2'}]),j('c','2026-01-05',[]),j('d','2026-01-11',[{vendorId:'v1'}]),j('e','2026-01-09',[],'a')]});
 assert.deepEqual(out.map(o=>[o.id,o.vendorId,!!o.unresolvedVendor]),[['a','v1',false],['c',null,true],['e','v1',false]]);});
