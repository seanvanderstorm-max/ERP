import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {createRecord} from '../src/commands/receipt.js';
import {cashShadowFixture} from './helpers/cash-shadow-fixture.js';
import {openingCommand as command,openingRead as read} from '../src/openings/service.js';
import {statementCommand,statementRead} from '../src/statements/service.js';
import {statementManifest} from '../src/statements/manifest.js';
import {openingManifest} from '../src/openings/manifest.js';
import {statementOpening} from '../src/statements/opening.js';
import {withScope} from '../src/db/scope.js';
process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';process.env.ROOF_CASH_SHADOW_POSTING='synthetic_only';

const shift=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
async function fixture(db:any){
 const f=await cashShadowFixture(db),policy=await f.prepareShadowPolicy();
 // Shadow activity is dated f.day for f.job.customerId; an opening must be as of an earlier day to avoid overlap.
 await f.recordPost(policy,f.receiptPin);await f.recordPost(policy,f.applicationPin);await f.recordPost(policy,f.creditApplicationPin);
 const other=(await createRecord(db.pool,f.ctx,{kind:'customers',key:'opening-other-customer-'+crypto.randomUUID(),payload:{displayName:'Opening second customer'}})).result.record;
 const asOf=shift(f.day,-1);
 const line=(customerId:string,kind:string,cents:string,reference:string,dueDate?:string)=>({customerId,kind,cents,reference,...(dueDate?{dueDate}:{})});
 // Customer A: invoices 100000 + 25000, unapplied credit 5000, unapplied receipt 7000 => AR opening 120000. Customer B: invoice 20000 => 20000. Total 140000.
 const lines=()=>[line(f.job.customerId,'invoice_open','100000','QB-INV-1001',shift(asOf,30)),line(f.job.customerId,'invoice_open','25000','QB-INV-1002'),line(f.job.customerId,'unapplied_credit','5000','QB-CM-2001'),line(f.job.customerId,'unapplied_receipt','7000','QB-PMT-3001'),line(other.id,'invoice_open','20000','QB-INV-1003')];
 const data=(over:any={})=>({title:'Synthetic opening balance declaration',asOf,controlCents:'140000',notes:'Declared from the synthetic QuickBooks A/R aging; QuickBooks remains authoritative',lines:lines(),documents:f.documents,...over});
 const create=(d:any,key='opening-'+crypto.randomUUID())=>command(db.pool,f.writer,'create',{kind:'opening_balance',data:d},key);
 const get=(id:string)=>read(db.pool,f.writer,'get',{id}) as Promise<any>;
 async function approve(id:string,revision=1){await command(db.pool,f.writer,'submit',{reason:'Frozen declaration reviewed'},'submit-'+id+'-'+revision,id,revision);const r=await get(id);return command(db.pool,f.reviewer,'accept',{reason:'Independent opening review against the cited evidence',sha256:r.sha256},'accept-'+id+'-'+revision,id,r.revision);}
 return {...f,shadowPolicy:policy,other,asOf,line,lines,openingData:data,createOpening:create,getOpening:get,approveOpening:approve};
}


async function withStatements(db:any){const f=await fixture(db),sdata=(cutoff=f.day)=>({title:'Statement with declared opening',customerId:f.job.customerId,cutoff,notes:'Synthetic only',documents:f.documents}),
 sget=(id:string)=>statementRead(db.pool,f.writer,'get',{id}) as Promise<any>,
 screate=(cutoff=f.day)=>statementCommand(db.pool,f.writer,'create',{kind:'statement',data:sdata(cutoff)},'st-'+crypto.randomUUID()),
 ssubmit=async(id:string,rev=1)=>statementCommand(db.pool,f.writer,'submit',{reason:'Frozen basis reviewed'},'st-submit-'+id+'-'+rev,id,rev),
 saccept=async(id:string)=>{const r=await sget(id);return statementCommand(db.pool,f.reviewer,'accept',{reason:'Independent statement review',sha256:r.sha256},'st-accept-'+id+'-'+r.revision,id,r.revision);};
 return {...f,sdata,sget,screate,ssubmit,saccept};}

test('without an accepted declaration statements behave as before: opening unknown',async()=>{const db=await setupDatabase();try{const f=await withStatements(db),r=(await f.screate()).result.record;
 assert.equal(r.packet.openingBalanceKnown,false);assert.deepEqual(r.packet.opening,{applied:false,reason:'no_accepted_declaration'});}finally{await db.close();}});

test('an accepted declaration is shown beside movement: closing AR = declared opening + movement',async()=>{const db=await setupDatabase();try{const f=await withStatements(db),o=(await f.createOpening(f.openingData())).result.record;await f.approveOpening(o.id);const acc=await f.getOpening(o.id);
 const r=(await f.screate()).result.record,p=r.packet,op=p.opening;assert.equal(p.openingBalanceKnown,true);assert.equal(op.applied,true);assert.equal(op.declared.arOpeningCents,'120000');assert.equal(op.declared.invoicesOpenCents,'125000');assert.equal(op.declared.unappliedCreditsCents,'5000');assert.equal(op.declared.unappliedReceiptsCents,'7000');
 assert.equal(op.movementCents,p.balances.arMovementCents);assert.equal(op.closingArCents,String(BigInt('120000')+BigInt(p.balances.arMovementCents)));assert.equal(op.closingUnappliedReceiptsCents,String(7000n+BigInt(p.balances.unappliedReceiptsCents)));
 assert.equal(op.lines.length,4);assert.ok(op.lines.every((l:any)=>l.customerId===f.job.customerId));assert.equal(op.declarationBasisSha256,acc.packet.basisSha256);assert.equal(op.declarationSha256,((await read(db.pool,f.writer,'versions',{id:o.id})) as any).records.find((v:any)=>v.action==='accept').snapshotSha256);
 // Declared lines are never merged into the retained invoice/credit allocation rows.
 assert.ok(p.invoices.every((i:any)=>!op.lines.some((l:any)=>l.reference===i.reference)));}finally{await db.close();}});

test('declared opening is not applied when the customer is undeclared or the cutoff precedes it',async()=>{const db=await setupDatabase();try{const f=await withStatements(db),o=(await f.createOpening(f.openingData({lines:[f.line(f.other.id,'invoice_open','20000','QB-INV-9')],controlCents:'20000'}))).result.record;await f.approveOpening(o.id);
 const a=(await f.screate()).result.record;assert.equal(a.packet.openingBalanceKnown,false);assert.equal(a.packet.opening.applied,false);assert.equal(a.packet.opening.reason,'customer_not_declared');assert.ok(a.packet.opening.declarationVersionId);
 const cur=await f.getOpening(o.id);await command(db.pool,f.writer,'revise',{reason:'Replace with the primary customer declared'},'st-reopen',o.id,cur.revision);const d2=(await f.createOpening(f.openingData())).result.record;await f.approveOpening(d2.id);
 const early=(await f.screate(shift(f.asOf,-3))).result.record;assert.equal(early.packet.opening.applied,false);assert.equal(early.packet.opening.reason,'declaration_after_cutoff');assert.equal(early.packet.openingBalanceKnown,false);}finally{await db.close();}});

test('pure rule: activity on or before the declaration date leaves the opening unapplied',()=>{const decl={versionId:'v',sha256:'h',packet:{asOf:'2026-01-10',basisSha256:'b',customers:[{customerId:'c1',invoicesOpenCents:'100',unappliedCreditsCents:'0',unappliedReceiptsCents:'0',arOpeningCents:'100'}],lines:[]}},j={id:'j1',kind:'post',sha256:'x',payload:{customer:{id:'c1'},accountingDate:'2026-01-10'}};
 const r:any=statementOpening(decl,'c1','2026-02-01',{arMovementCents:'5',unappliedReceiptsCents:'0'},{rows:[j]},{rows:[]});assert.equal(r.applied,false);assert.equal(r.reason,'activity_on_or_before_declaration_date');assert.equal(r.overlapCount,1);
 const ok:any=statementOpening(decl,'c1','2026-02-01',{arMovementCents:'5',unappliedReceiptsCents:'0'},{rows:[{...j,payload:{customer:{id:'c1'},accountingDate:'2026-01-11'}}]},{rows:[]});assert.equal(ok.applied,true);assert.equal(ok.closingArCents,'105');});

test('a frozen statement goes stale when the declaration is accepted, reopened or replaced',async()=>{const db=await setupDatabase();try{const f=await withStatements(db);
 const a=(await f.screate()).result.record;await f.ssubmit(a.id);const o=(await f.createOpening(f.openingData())).result.record;await f.approveOpening(o.id);
 await assert.rejects(f.saccept(a.id),{code:'STATEMENT_SOURCES_CHANGED'});
 const b=(await f.screate()).result.record;await f.ssubmit(b.id);assert.equal((await f.sget(b.id)).packet.opening.applied,true);
 const cur=await f.getOpening(o.id);await command(db.pool,f.writer,'revise',{reason:'Reopen the declaration'},'stale-reopen',o.id,cur.revision);await assert.rejects(f.saccept(b.id),{code:'STATEMENT_SOURCES_CHANGED'});}finally{await db.close();}});

test('accepted statement exports the opening block and recovery verifies it against the pinned declaration even after the declaration is reopened',async()=>{const db=await setupDatabase();try{const f=await withStatements(db),o=(await f.createOpening(f.openingData())).result.record;await f.approveOpening(o.id);
 const r=(await f.screate()).result.record;await f.ssubmit(r.id);await f.saccept(r.id);const e:any=await statementRead(db.pool,f.writer,'export',{id:r.id});assert.equal(e.statement.openingBalanceKnown,true);assert.equal(e.statement.opening.applied,true);assert.equal(e.statement.opening.declared.arOpeningCents,'120000');assert.ok(e.statement.disclosures.some((d:string)=>/declaration/i.test(d)));
 const rep:any=await statementRead(db.pool,f.writer,'report');assert.equal(rep.openingBalancesEstablished,true);const row=rep.customers.find((c:any)=>c.customerId===f.job.customerId);assert.equal(row.openingBalanceKnown,true);
 await statementManifest(db.pool,f.writer);
 const cur=await f.getOpening(o.id);await command(db.pool,f.writer,'revise',{reason:'Reopen after statement was accepted'},'rec-reopen',o.id,cur.revision);await statementManifest(db.pool,f.writer);await openingManifest(db.pool,f.writer);
 await withScope(db.owner,f.writer,c=>c.query("UPDATE roof_ops.statement_version SET snapshot=jsonb_set(snapshot,'{packet,opening,closingArCents}','\"1\"') WHERE record_id=$1 AND number=(SELECT max(number) FROM roof_ops.statement_version WHERE record_id=$1)",[r.id]));
 await assert.rejects(statementManifest(db.pool,f.writer),{code:'STATEMENT_INTEGRITY'});}finally{await db.close();}});

test('applied declared figures need openings:read on every read path, and declared-only customers appear in the report',async()=>{const db=await setupDatabase();try{const f=await withStatements(db),o=(await f.createOpening(f.openingData({lines:[f.line(f.job.customerId,'invoice_open','100000','QB-INV-G1'),f.line(f.other.id,'invoice_open','20000','QB-INV-G2')],controlCents:'120000'}))).result.record;await f.approveOpening(o.id);
 const r=(await f.screate()).result.record;await f.ssubmit(r.id);await f.saccept(r.id);
 const rep:any=await statementRead(db.pool,f.writer,'report');assert.ok(rep.customers.some((c:any)=>c.customerId===f.other.id&&c.openingBalanceKnown===true));assert.equal(rep.openingBalancesEstablished,true);
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'openings:read') WHERE id=$1",[f.writer.subject]);
 for(const kind of ['get','versions','export'])await assert.rejects(statementRead(db.pool,f.writer,kind as any,{id:r.id}),{code:'FORBIDDEN'},kind);
 await assert.rejects(statementRead(db.pool,f.writer,'report'),{code:'FORBIDDEN'});}finally{await db.close();}});
