import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBankReview,bankReviewCalculation} from '../src/bank-reviews/calculation.js';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const line=(n:number,cents:string,date='2026-10-10')=>({lineId:n.toString(16).padStart(64,'0'),externalId:'OBS-'+n,postedDate:date,description:'Bank observation',amountCents:cents});
const book=(n:number,cents:string,date='2026-10-10',over:any={})=>({ledger:'payment',journalId:id(n),sha256:'a'.repeat(64),kind:'entry',targetJournalId:null,sourceId:id(n+100),sourceVersionId:id(n+200),accountingDate:date,amountCents:cents,reference:'BOOK-'+n,eligible:true,reversedAtCutoff:false,reversedAfterCutoff:false,sourceStatus:'current',...over});
const bk=(n:number,ledger='payment')=>'book:'+ledger+':'+id(n),bankKey=(n:number,version=20)=>'bank:'+id(version)+':'+n.toString(16).padStart(64,'0');
const source=(banks:any[]=[],books:any[]=[],over:any={})=>{const {startsOn='2026-10-10',endsOn=startsOn,bankOpening='10000',bookOpening='10000',bankClosing='10000',bookClosing='10000',version=20,duplicateLikeCount=0,...extra}=over;return {import:{versionId:id(version),snapshot:{data:{startsOn,endsOn},packet:{startsOn,endsOn,openingCents:bankOpening,closingCents:bankClosing,duplicateLikeCount}}},policy:{id:id(30)},matchWindowDays:3,comparison:{unmatchedBankLines:banks,unmatchedBookRows:books,matches:[],totals:{bankOpeningCents:bankOpening,bookOpeningCents:bookOpening,bankClosingCents:bankClosing,bookClosingCents:bookClosing}},...extra};};
const proof={jobId:id(1),documentId:id(2),versionId:id(3)};
const data=(over:any={})=>({title:'Bank exception review',documents:[proof],notes:'Preparation only',reconciliationId:id(40),reconciliationVersionId:id(41),previousReviewId:null,previousReviewVersionId:null,openingBookItems:[],openingDeclaration:'Explicit reviewed opening declaration; no external reconciliation',matches:[],reversalPairs:[],dispositions:[],acknowledgeExceptions:true,...over});
const continuation=(over:any={})=>data({previousReviewId:id(50),previousReviewVersionId:id(51),openingDeclaration:'',...over});
const disposition=(itemKey:string,over:any={})=>({itemKey,classification:'timing',reason:'Evidence-supported follow-up',followUpOn:'2026-10-12',...over});

test('review normalization preserves exact references and requires declared initial openings',()=>{
 const normalized=normalizeBankReview('review',data());assert.equal(normalized.openingDeclaration,data().openingDeclaration);assert.equal(normalized.previousReviewId,null);
 assert.throws(()=>normalizeBankReview('statement',data()));assert.throws(()=>normalizeBankReview('review',data({openingDeclaration:''})));
 assert.throws(()=>normalizeBankReview('review',data({previousReviewId:id(50)})));
 assert.throws(()=>normalizeBankReview('review',continuation({openingBookItems:[{ledger:'payment',journalId:id(1)}]})));
 assert.throws(()=>normalizeBankReview('review',continuation({openingDeclaration:'Undeclared override'})));
 assert.throws(()=>normalizeBankReview('review',{...data(),productionPosting:true}));
});

test('normalization bounds keys, duplicates, dates and supported classifications',()=>{
 for(const key of ['book:other:'+id(1),'book:cash:not-uuid','bank:'+id(20)+':not-hash'])assert.throws(()=>normalizeBankReview('review',data({dispositions:[disposition(key)]})));
 assert.throws(()=>normalizeBankReview('review',data({openingBookItems:[{ledger:'cash',journalId:id(1)},{ledger:'cash',journalId:id(1)}]})));
 assert.throws(()=>normalizeBankReview('review',data({matches:[{bankKey:bankKey(1),bookKey:bk(1)},{bankKey:bankKey(1),bookKey:bk(2)}]})));
 assert.throws(()=>normalizeBankReview('review',data({dispositions:[disposition(bk(1)),disposition(bk(1))]})));
 for(const over of [{classification:'resolved'},{reason:''},{followUpOn:'2026-02-30'}])assert.throws(()=>normalizeBankReview('review',data({dispositions:[disposition(bk(1),over)]})));
 assert.throws(()=>normalizeBankReview('review',data({matches:Array(2001).fill({bankKey:bankKey(1),bookKey:bk(1)})})));
});

test('exact current matches compare once without changing source amounts',()=>{
 const b=book(1,'-6000'),p=source([line(1,'-6000')],[b],{bankClosing:'4000',bookClosing:'4000'}),before=structuredClone(p);
 const r=bankReviewCalculation(p,null,[b],data({matches:[{bankKey:bankKey(1),bookKey:bk(1)}]}));
 assert.equal(r.closingOutstanding.length,0);assert.equal(r.unclassifiedKeys.length,0);assert.equal(r.invalidBookKeys.length,0);assert.equal(r.totals.rawDifferenceCents,'0');assert.equal(r.totals.residualDifferenceCents,'0');assert.deepEqual(p,before);
 assert.equal(r.currentBankItems[0]!.key,bankKey(1));assert.equal(r.currentBookItems[0]!.key,bk(1));assert.equal(r.currentBookItems[0]!.carried,false);
});

test('withdrawals and deposits in transit explain opposite bank-minus-book effects',()=>{
 const withdrawal=book(1,'-6000'),deposit=book(2,'50000',undefined,{ledger:'cash'});
 const a=bankReviewCalculation(source([],[withdrawal],{bookClosing:'4000'}),null,[withdrawal],data());
 assert.equal(a.totals.rawDifferenceCents,'6000');assert.equal(a.totals.bookOutstandingCents,'-6000');assert.equal(a.totals.explainedDifferenceCents,'6000');assert.equal(a.totals.residualDifferenceCents,'0');
 const b=bankReviewCalculation(source([],[deposit],{bookClosing:'60000'}),null,[deposit],data());
 assert.equal(b.totals.rawDifferenceCents,'-50000');assert.equal(b.totals.explainedDifferenceCents,'-50000');assert.equal(b.totals.residualDifferenceCents,'0');
});

test('classified bank fees stay outstanding and do not become book postings',()=>{
 const p=source([line(1,'-100')],[],{bankClosing:'9900'}),r=bankReviewCalculation(p,null,[],data({dispositions:[disposition(bankKey(1),{classification:'bank_fee'})]}));
 assert.equal(r.closingOutstanding.length,1);assert.equal(r.closingOutstanding[0]!.side,'bank');assert.equal(r.unclassifiedKeys.length,0);assert.equal(r.totals.bankOutstandingCents,'-100');assert.equal(r.totals.explainedDifferenceCents,'-100');assert.equal(r.totals.residualDifferenceCents,'0');assert.equal(r.totals.bookClosingCents,'10000');assert.ok(r.unresolvedCount>0);
});

test('initial reviewed prior book selection is explicit and other old rows remain untracked',()=>{
 const selected=book(1,'-6000','2026-10-09'),unknown=book(2,'2500','2026-10-08');
 const r=bankReviewCalculation(source([],[],{bookOpening:'4000',bookClosing:'4000'}),null,[selected,unknown],data({openingBookItems:[{ledger:'payment',journalId:id(1)}]}));
 assert.equal(r.openingItems.length,1);assert.equal(r.openingItems[0]!.carried,true);assert.equal(r.priorUntrackedBookCount,1);assert.equal(r.totals.openingRawDifferenceCents,'6000');assert.equal(r.totals.openingExplainedDifferenceCents,'6000');assert.equal(r.totals.openingResidualDifferenceCents,'0');
 for(const invalid of [book(3,'1'),book(3,'1','2026-10-09',{eligible:false})])assert.throws(()=>bankReviewCalculation(source(),null,[invalid],data({openingBookItems:[{ledger:'payment',journalId:id(3)}]})));
});

test('unexplained opening and closing differences remain exact rather than being forced to zero',()=>{
 const r=bankReviewCalculation(source([],[],{bankOpening:'12000',bankClosing:'12000'}),null,[],data());
 assert.equal(r.totals.openingRawDifferenceCents,'2000');assert.equal(r.totals.openingResidualDifferenceCents,'2000');assert.equal(r.totals.rawDifferenceCents,'2000');assert.equal(r.totals.residualDifferenceCents,'2000');assert.ok(r.unresolvedCount>0);
});

test('a carried withdrawal matches the next period without being added to book movement twice',()=>{
 const old=book(1,'-6000'),prior=bankReviewCalculation(source([],[old],{bookClosing:'4000'}),null,[old],data({dispositions:[disposition(bk(1))]}));
 const current=source([line(2,'-6000','2026-10-11')],[],{startsOn:'2026-10-11',bankOpening:'10000',bookOpening:'4000',bankClosing:'4000',bookClosing:'4000',version:21});
 const r=bankReviewCalculation(current,prior,[old],continuation({matches:[{bankKey:bankKey(2,21),bookKey:bk(1)}]}));
 assert.equal(r.openingItems[0]!.key,bk(1));assert.equal(r.closingOutstanding.length,0);assert.equal(r.totals.bookOpeningCents,'4000');assert.equal(r.totals.bookClosingCents,'4000');assert.equal(r.totals.rawDifferenceCents,'0');assert.equal(r.totals.residualDifferenceCents,'0');assert.equal(r.priorUntrackedBookCount,0);
});

test('a carried bank observation matches a later book deposit across the period boundary',()=>{
 const prior=bankReviewCalculation(source([line(1,'500')],[],{bankClosing:'10500'}),null,[],data({dispositions:[disposition(bankKey(1))]})),later=book(2,'500','2026-10-11',{ledger:'cash'});
 const r=bankReviewCalculation(source([],[later],{startsOn:'2026-10-11',bankOpening:'10500',bookOpening:'10000',bankClosing:'10500',bookClosing:'10500',version:21}),prior,[later],continuation({matches:[{bankKey:bankKey(1),bookKey:bk(2,'cash')}]}));
 assert.equal(r.openingItems[0]!.importVersionId,id(20));assert.equal(r.closingOutstanding.length,0);assert.equal(r.totals.rawDifferenceCents,'0');
});

test('continuation requires contiguous periods and both opening ties',()=>{
 const prior=bankReviewCalculation(source(),null,[],data());
 for(const over of [{startsOn:'2026-10-12'},{startsOn:'2026-10-10'},{startsOn:'2026-10-11',bankOpening:'9999'},{startsOn:'2026-10-11',bookOpening:'9999'}])assert.throws(()=>bankReviewCalculation(source([],[],over),prior,[],continuation()));
 assert.throws(()=>bankReviewCalculation(source([],[],{startsOn:'2026-10-11'}),prior,[],data()));
});

test('current matches enforce window, signs, amounts, uniqueness and eligibility',()=>{
 const b=book(1,'6000'),p=source([line(1,'6000')],[b]);
 for(const changed of [{amountCents:'-6000'},{amountCents:'6001'},{eligible:false},{reversedAtCutoff:true},{accountingDate:'2026-10-05'}])assert.throws(()=>bankReviewCalculation(p,null,[{...b,...changed}],data({matches:[{bankKey:bankKey(1),bookKey:bk(1)}]})));
 assert.throws(()=>bankReviewCalculation(p,null,[b],data({matches:[{bankKey:bankKey(1),bookKey:bk(1)},{bankKey:bankKey(1),bookKey:bk(1)}]})));
 assert.throws(()=>bankReviewCalculation(p,null,[b],data({matches:[{bankKey:bankKey(99),bookKey:bk(1)}]})));
 const atBoundary=book(1,'6000','2026-10-07'),outside=book(1,'6000','2026-10-06'),matchData=data({matches:[{bankKey:bankKey(1),bookKey:bk(1)}]});
 assert.equal(bankReviewCalculation(source([line(1,'6000')],[atBoundary],{startsOn:'2026-10-01',endsOn:'2026-10-10'}),null,[atBoundary],matchData).closingOutstanding.length,0);
 assert.throws(()=>bankReviewCalculation(source([line(1,'6000')],[outside],{startsOn:'2026-10-01',endsOn:'2026-10-10'}),null,[outside],matchData),/date window/);
});

test('carried matches may bridge a long date window with exact reviewed provenance',()=>{
 const old=book(1,'-6000','2026-09-01'),prior=bankReviewCalculation(source([],[],{bookOpening:'4000',bookClosing:'4000'}),null,[old],data({openingBookItems:[{ledger:'payment',journalId:id(1)}],dispositions:[disposition(bk(1))]}));
 const p=source([line(1,'-6000','2026-10-11')],[],{startsOn:'2026-10-11',bookOpening:'4000',bankClosing:'4000',bookClosing:'4000',version:21});
 assert.equal(bankReviewCalculation(p,prior,[old],continuation({matches:[{bankKey:bankKey(1,21),bookKey:bk(1)}]})).closingOutstanding.length,0);
});

test('invalid carried source remains visible and cannot be matched or silently dropped',()=>{
 const old=book(1,'-6000'),prior=bankReviewCalculation(source([],[old],{bookClosing:'4000'}),null,[old],data()),pending={...old,eligible:false,sourceStatus:'pending_correction'};
 const p=source([line(2,'-6000','2026-10-11')],[],{startsOn:'2026-10-11',bookOpening:'4000',bankClosing:'4000',bookClosing:'4000',version:21});
 const r=bankReviewCalculation(p,prior,[pending],continuation());assert.deepEqual(r.invalidBookKeys,[bk(1)]);assert.ok(r.closingOutstanding.some((x:any)=>x.key===bk(1)));assert.throws(()=>bankReviewCalculation(p,prior,[pending],continuation({matches:[{bankKey:bankKey(2,21),bookKey:bk(1)}]})));
 assert.throws(()=>bankReviewCalculation(p,prior,[],continuation()));
});

test('explicit reversal pairing consumes an outstanding item and its exact opposite target reversal',()=>{
 const old=book(1,'-6000'),prior=bankReviewCalculation(source([],[old],{bookClosing:'4000'}),null,[old],data()),reversed={...old,eligible:false,reversedAtCutoff:true},reverse=book(2,'6000','2026-10-11',{kind:'reversal',targetJournalId:old.journalId,eligible:false});
 const p=source([],[reverse],{startsOn:'2026-10-11',bookOpening:'4000',bookClosing:'10000',version:21}),pairs=[{bookKey:bk(1),reversalKey:bk(2),reason:'Exact linked cancellation; nothing bank-cleared'}];
 const r=bankReviewCalculation(p,prior,[reversed,reverse],continuation({reversalPairs:pairs}));assert.equal(r.closingOutstanding.length,0);assert.deepEqual(r.invalidBookKeys,[]);assert.equal(r.totals.residualDifferenceCents,'0');
 for(const over of [{amountCents:'5999'},{targetJournalId:id(99)},{ledger:'cash'},{kind:'entry'}])assert.throws(()=>bankReviewCalculation(p,prior,[reversed,{...reverse,...over}],continuation({reversalPairs:pairs})));
 assert.throws(()=>bankReviewCalculation(p,prior,[reversed,reverse],continuation({reversalPairs:[...pairs,...pairs]})));
});

test('unpaired current reversals and now-reversed originals block valid closing carry',()=>{
 const original=book(1,'-6000',undefined,{eligible:false,reversedAtCutoff:true}),reverse=book(2,'6000',undefined,{kind:'reversal',targetJournalId:id(1),eligible:false});
 const r=bankReviewCalculation(source([],[original,reverse]),null,[original,reverse],data());assert.deepEqual(r.invalidBookKeys,[bk(1),bk(2)]);assert.equal(r.closingOutstanding.length,2);
});

test('every closing item needs one supported disposition and consumed items reject stale dispositions',()=>{
 const b=book(1,'-6000'),p=source([line(1,'-6000')],[b]);
 const draft=bankReviewCalculation(p,null,[b],data());assert.equal(draft.unclassifiedKeys.length,2);
 const reviewed=bankReviewCalculation(p,null,[b],data({dispositions:[disposition(bankKey(1)),disposition(bk(1),{classification:'source_correction'})]}));assert.deepEqual(reviewed.unclassifiedKeys,[]);
 assert.throws(()=>bankReviewCalculation(p,null,[b],data({matches:[{bankKey:bankKey(1),bookKey:bk(1)}],dispositions:[disposition(bankKey(1))]})));
 assert.throws(()=>bankReviewCalculation(p,null,[b],data({dispositions:[disposition(bankKey(1),{followUpOn:'2026-10-09'})]})));
});

test('known matched books remain tracked across carry chains and new backdated journals are disclosed',()=>{
 const old=book(1,'-6000'),prior=bankReviewCalculation(source([line(1,'-6000')],[old],{bankClosing:'4000',bookClosing:'4000'}),null,[old],data({matches:[{bankKey:bankKey(1),bookKey:bk(1)}]}));
 const current=source([],[],{startsOn:'2026-10-11',bankOpening:'4000',bookOpening:'4000',bankClosing:'4000',bookClosing:'4000',version:21}),late=book(2,'300','2026-10-08');
 assert.equal(bankReviewCalculation(current,prior,[old],continuation()).priorUntrackedBookCount,0);assert.equal(bankReviewCalculation(current,prior,[old,late],continuation()).priorUntrackedBookCount,1);
});

test('large signed amounts retain exact whole cents and deterministic canonical ordering',()=>{
 const b=book(2,'9007199254740993'),a=book(1,'-9007199254740992'),p=source([],[b,a],{bookClosing:'10001'});
 const r=bankReviewCalculation(p,null,[a,b],data());assert.equal(r.totals.bookOutstandingCents,'1');assert.equal(r.totals.rawDifferenceCents,'-1');assert.equal(r.totals.residualDifferenceCents,'0');assert.deepEqual(r.bookItems.map((x:any)=>x.key),[bk(1),bk(2)]);
});
