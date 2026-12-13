import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {bankCents,normalizeBankPreparation,parseBankCSV,bankComparison,MAX_BANK_CSV_BYTES} from '../src/bank-preparation/calculation.js';

const header='external_id,posted_date,description,amount_cents';
const parse=(content:string)=>parseBankCSV(Buffer.from(header+'\n'+content),'2026-10-01','2026-10-29');
const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const proof={jobId:uuid(1),documentId:uuid(2),versionId:uuid(3)};
const packet=(lines:any[],over:any={})=>({startsOn:'2026-10-01',endsOn:'2026-10-29',openingCents:'1000',closingCents:'1500',lines,movementCents:lines.reduce((n,l)=>n+BigInt(l.amountCents),0n).toString(),duplicateLikeCount:0,...over});
const line=(lineId:string,amountCents:string,postedDate='2026-10-10')=>({lineId,externalId:lineId,postedDate,description:'Observed bank activity',amountCents});
const book=(journalId:string,amountCents:string,over:any={})=>({ledger:'cash',journalId,sha256:'a'.repeat(64),kind:'entry',targetJournalId:null,sourceId:uuid(50),sourceVersionId:uuid(51),accountingDate:'2026-10-10',amountCents,reference:'OBSERVED-1',eligible:true,reversedAtCutoff:false,reversedAfterCutoff:false,sourceStatus:'current_version_posted',...over});
const match=(lineId:string,journalId:string,ledger='cash')=>({lineId,ledger,journalId});

test('bank CSV retains exact source identity, quoted text, signed cents and Unicode',()=>{
 const bytes=Buffer.from(header+'\r\nDeposit-A,2026-10-10,"Customer, \"\"roof\"\" — Austin",9007199254740993\r\nCheck-1,2026-10-11,Supplier withdrawal,-6000\r\n');
 const r=parseBankCSV(bytes,'2026-10-01','2026-10-29');
 assert.equal(r.format,'roofus-bank-csv-v1');assert.equal(r.sourceSha256,createHash('sha256').update(bytes).digest('hex'));assert.equal(r.byteLength,bytes.length);
 assert.deepEqual(r.lines.map(l=>[l.externalId,l.description,l.amountCents]),[['Deposit-A','Customer, "roof" — Austin','9007199254740993'],['Check-1','Supplier withdrawal','-6000']]);
 assert.equal(r.movementCents,'9007199254734993');assert.equal(r.duplicateLikeCount,0);
});

test('bank line identities are stable across source order while source hashes remain byte-exact',()=>{
 const a=parse('A,2026-10-10,Deposit,500\nB,2026-10-11,Check,-100'),b=parse('B,2026-10-11,Check,-100\nA,2026-10-10,Deposit,500\n');
 assert.equal(a.lines[0]!.lineId,b.lines[1]!.lineId);assert.equal(a.lines[1]!.lineId,b.lines[0]!.lineId);assert.notEqual(a.sourceSha256,b.sourceSha256);
 assert.match(a.lines[0]!.lineId,/^[a-f0-9]{64}$/);
});

test('external IDs are exact and case-sensitive; similar rows are disclosed without collapsing them',()=>{
 const r=parse('A,2026-10-10,Deposit,500\na,2026-10-10,Deposit,500\nＡ,2026-10-10,Deposit,500');
 assert.equal(r.lines.length,3);assert.equal(new Set(r.lines.map(l=>l.lineId)).size,3);assert.equal(r.movementCents,'1500');assert.equal(r.duplicateLikeCount,2);
 assert.throws(()=>parse('A,2026-10-10,Deposit,500\nA,2026-10-11,Another,400'),/distinct/);
 for(const id of [' A','A ',''])assert.throws(()=>parse(`${id},2026-10-10,Deposit,500`));
});

test('bank parser rejects malformed headers, dimensions, quotes, blank activity and invalid separators',()=>{
 for(const content of [header,header+'\n',header+'\n\n',header.toUpperCase()+'\nA,2026-10-10,Deposit,1',header+'\nA,2026-10-10,Deposit',header+'\nA,2026-10-10,Deposit,1,extra',header+'\nA,2026-10-10,"broken,1',header+'\nA,2026-10-10,"closed"tail,1',header+'\nA,2026-10-10,bad"quote,1',header+'\rA,2026-10-10,Deposit,1',header+'\nA,2026-10-10,"multi\nline",1']){
  assert.throws(()=>parseBankCSV(Buffer.from(content),'2026-10-01','2026-10-29'),/./,content);
 }
});

test('bank parser rejects replacement UTF-8, BOM headers and control bytes',()=>{
 const start=Buffer.from(header+'\nA,2026-10-10,Deposit');
 for(const invalid of [Buffer.concat([start,Buffer.from([0xc3,0x28]),Buffer.from(',1')]),Buffer.from('\ufeff'+header+'\nA,2026-10-10,Deposit,1'),Buffer.from(header+'\nA,2026-10-10,De\tposit,1'),Buffer.from(header+'\nA,2026-10-10,De\u0085posit,1'),Buffer.from(header+'\nA,2026-10-10,Deposit\0,1')])assert.throws(()=>parseBankCSV(invalid,'2026-10-01','2026-10-29'));
});

test('bank amounts are canonical, nonzero signed cents and never floating point',()=>{
 for(const cents of ['0','-0','+5','01','-01','1.5','1e3',' 5','5 ','1000000000000000000'])assert.throws(()=>parse('A,2026-10-10,Deposit,'+cents));
 assert.equal(bankCents('0'),'0');assert.equal(bankCents('-999999999999999999'),'-999999999999999999');
 assert.equal(parse('A,2026-10-10,Deposit,999999999999999999').movementCents,'999999999999999999');
});

test('bank dates must be real ISO days inside the explicit nonfuture statement period',()=>{
 for(const day of ['2026-02-30','2026-10-1','2026-09-30','2026-10-30','2026-10-10T00:00:00Z'])assert.throws(()=>parse(`A,${day},Deposit,1`));
 assert.throws(()=>parseBankCSV(Buffer.from(header+'\nA,2099-01-01,Deposit,1'),'2099-01-01','2099-01-31'));
 assert.throws(()=>parseBankCSV(Buffer.from(header+'\nA,2026-10-10,Deposit,1'),'2026-10-29','2026-10-01'));
});

test('bank source, row and cell bounds fail closed',()=>{
 assert.throws(()=>parseBankCSV(Buffer.alloc(MAX_BANK_CSV_BYTES+1,65),'2026-10-01','2026-10-29'));
 assert.throws(()=>parseBankCSV(Buffer.alloc(0),'2026-10-01','2026-10-29'));
 assert.throws(()=>parse('A'.repeat(201)+',2026-10-10,Deposit,1'));
 assert.throws(()=>parse('A,2026-10-10,'+'x'.repeat(1001)+',1'));
 const rows=Array.from({length:1000},(_,i)=>`ID-${i},2026-10-10,Deposit,1`);
 assert.equal(parse(rows.join('\n')).lines.length,1000);assert.throws(()=>parse([...rows,'TOO-MANY,2026-10-10,Deposit,1'].join('\n')));
});

test('exact matching compares bank and book once, preserving all independent totals',()=>{
 const p=packet([line('deposit','800'),line('payment','-300')]),books=[book(uuid(10),'800'),book(uuid(11),'-300',{ledger:'payment'})];
 const r=bankComparison(p,books,[match('deposit',uuid(10)),match('payment',uuid(11),'payment')],'1000',2);
 assert.deepEqual(r.totals,{bankOpeningCents:'1000',bankMovementCents:'500',bankClosingCents:'1500',bankControlDifferenceCents:'0',bookOpeningCents:'1000',bookMovementCents:'500',bookClosingCents:'1500',differenceCents:'0'});
 assert.equal(r.exceptionCount,0);assert.equal(r.unmatchedBankLines.length,0);assert.equal(r.unmatchedBookRows.length,0);assert.equal(r.matches.length,2);
});

test('suggestions remain proposals and retain multiple ambiguous same-amount candidates',()=>{
 const p=packet([line('A','500')]),books=[book(uuid(10),'500'),book(uuid(11),'500'),book(uuid(12),'-500',{ledger:'payment'})],r=bankComparison(p,books,[],'1000',0);
 assert.deepEqual(r.suggestions,[{lineId:'A',candidates:[{ledger:'cash',journalId:uuid(10)},{ledger:'cash',journalId:uuid(11)}]}]);assert.equal(r.matches.length,0);assert.equal(r.unmatchedBankLines.length,1);assert.equal(r.unmatchedBookRows.length,3);
});

test('matching rejects duplicate line/journal claims, wrong sign, amount, date and eligibility',()=>{
 const p=packet([line('A','500'),line('B','500')],{closingCents:'2000'}),j=book(uuid(10),'500');
 for(const pairs of [[match('A',uuid(10)),match('A',uuid(11))],[match('A',uuid(10)),match('B',uuid(10))]])assert.throws(()=>bankComparison(p,[j,book(uuid(11),'500')],pairs,'1000',2));
 for(const over of [{amountCents:'-500'},{amountCents:'499'},{accountingDate:'2026-10-13'},{accountingDate:'2026-09-30'},{accountingDate:'2026-10-30'},{eligible:false},{reversedAtCutoff:true}])assert.throws(()=>bankComparison(packet([line('A','500')]),[{...j,...over}],[match('A',uuid(10))],'1000',2));
 assert.throws(()=>bankComparison(packet([line('A','500')]),[j],[match('missing',uuid(10))],'1000',2));
 assert.throws(()=>bankComparison(packet([line('A','500')]),[j],[match('A',uuid(99))],'1000',2));
});

test('date window is inclusive and cannot cross the statement period',()=>{
 const p=packet([line('A','500','2026-10-12')]),j=book(uuid(10),'500');
 assert.equal(bankComparison(p,[j],[match('A',uuid(10))],'1000',2).matches.length,1);
 assert.throws(()=>bankComparison(p,[j],[match('A',uuid(10))],'1000',1));
 assert.throws(()=>bankComparison(p,[j],[],'1000',11));assert.throws(()=>bankComparison(p,[j],[],'1000',-1));
});

test('cutoff arithmetic retains original and reversal legs; later reversals do not rewrite earlier activity',()=>{
 const original=book(uuid(10),'500',{reversedAfterCutoff:true}),late=book(uuid(11),'-500',{kind:'reversal',targetJournalId:uuid(10),accountingDate:'2026-10-30'}),p=packet([line('A','500')]);
 const early=bankComparison(p,[original,late],[match('A',uuid(10))],'1000',0);assert.equal(early.totals.bookMovementCents,'500');assert.equal(early.excludedBookRows.length,1);assert.equal(early.periodBookRows[0]!.reversedAfterCutoff,true);
 const inside=bankComparison(packet([],{closingCents:'1000'}),[{...original,reversedAtCutoff:true},{...late,accountingDate:'2026-10-20'}],[],'1000',0);assert.equal(inside.totals.bookMovementCents,'0');assert.equal(inside.unmatchedBookRows.length,2);
});

test('prior-period book rows do not invent an outstanding opening and remain explicit exceptions',()=>{
 const p=packet([line('A','500')]),r=bankComparison(p,[book(uuid(10),'700',{accountingDate:'2026-09-30'}),book(uuid(11),'500')],[match('A',uuid(11))],'1000',0);
 assert.equal(r.totals.bookOpeningCents,'1000');assert.equal(r.totals.bookMovementCents,'500');assert.equal(r.totals.bookClosingCents,'1500');assert.equal(r.priorBookRows.length,1);assert.equal(r.exceptionCount,1);
});

test('comparison preserves negative differences, unmatched pending corrections and independently declared openings',()=>{
 const p=packet([line('A','500')],{closingCents:'1501'}),r=bankComparison(p,[book(uuid(10),'500',{eligible:false,sourceStatus:'pending_correction'})],[],'2000',0);
 assert.equal(r.totals.bankControlDifferenceCents,'-1');assert.equal(r.totals.differenceCents,'-999');assert.equal(r.totals.bookClosingCents,'2500');assert.equal(r.unmatchedBookRows[0]!.sourceStatus,'pending_correction');assert.equal(r.exceptionCount,4);
});

test('comparison keeps exact large cent values and duplicate-like exceptions without silently matching',()=>{
 const large='9007199254740993',p=packet([line('A',large)],{openingCents:large,closingCents:'18014398509481986',duplicateLikeCount:1}),r=bankComparison(p,[book(uuid(10),large)],[match('A',uuid(10))],large,0);
 assert.equal(r.totals.bankClosingCents,'18014398509481986');assert.equal(r.totals.bookClosingCents,'18014398509481986');assert.equal(r.totals.differenceCents,'0');assert.equal(r.exceptionCount,1);
 assert.throws(()=>bankComparison({...p,movementCents:'5'},[],[],large,0));
});

test('normalization binds source evidence, supported format and explicit review inputs',()=>{
 const common={title:'Bank preparation',documents:[proof],notes:''},policy={...common,profileId:uuid(4),profileVersionId:uuid(5),chartId:uuid(6),chartVersionId:uuid(7),accountLabel:'Operating •••• 1234',bankAccountCode:'1000-BANK',format:'roofus-bank-csv-v1',matchWindowDays:2};
 assert.deepEqual(normalizeBankPreparation('policy',policy),policy);
 const imp={...common,policyId:uuid(8),policyVersionId:uuid(9),startsOn:'2026-10-01',endsOn:'2026-10-29',openingCents:'0',closingCents:'-500',statementReference:'October 2026',sourceDocument:proof};
 assert.deepEqual(normalizeBankPreparation('import',imp),imp);
 assert.throws(()=>normalizeBankPreparation('import',{...imp,sourceDocument:{...proof,versionId:uuid(99)}}));
 assert.throws(()=>normalizeBankPreparation('policy',{...policy,format:'automatic-feed'}));
 assert.throws(()=>normalizeBankPreparation('policy',{...policy,matchWindowDays:2.5}));
 assert.throws(()=>normalizeBankPreparation('policy',{...policy,documents:[]}));
 const rec={...common,importId:uuid(10),importVersionId:uuid(11),bookOpeningCents:'0',matches:[match('line',uuid(12))],acknowledgeExceptions:false};
 assert.deepEqual(normalizeBankPreparation('reconciliation',rec),rec);
 assert.throws(()=>normalizeBankPreparation('reconciliation',{...rec,matches:[...rec.matches,...rec.matches]}));
 assert.throws(()=>normalizeBankPreparation('reconciliation',{...rec,acknowledgeExceptions:'yes'}));
 assert.throws(()=>normalizeBankPreparation('reconciliation',{...rec,unexpected:true}));
});
