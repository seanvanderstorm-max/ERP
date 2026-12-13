import {test} from 'node:test';
import assert from 'node:assert/strict';
import {kinds,normalizeBankAdjustment,validateBankTreatments,bankAdjustmentCalculation} from '../src/bank-adjustments/calculation.js';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const proof={jobId:id(1),documentId:id(2),versionId:id(3)};
const origin='a'.repeat(64),itemKey='bank:'+id(20)+':'+origin;
const rule=(over:any={})=>({code:'BANK_FEE',classification:'bank_fee',direction:'withdrawal',offsetAccountCode:'6100-FEES',declaration:'Controller-approved fee expense treatment; proposal only',...over});
const policy=(over:any={})=>({title:'Bank adjustment treatments',documents:[proof],notes:'Synthetic preparation',bankPolicyId:id(4),bankPolicyVersionId:id(5),profileId:id(6),profileVersionId:id(7),chartId:id(8),chartVersionId:id(9),periodId:id(10),periodVersionId:id(11),enabled:true,authority:'Independent controller declaration',treatments:[rule()],...over});
const adjustment=(over:any={})=>({title:'October bank fee',documents:[proof],notes:'No posting',policyId:id(12),policyVersionId:id(13),reviewId:id(14),reviewVersionId:id(15),itemKey,treatmentCode:'BANK_FEE',accountingDate:'2026-10-10',reference:'OCT-BANK-001',reason:'Unrecorded bank fee observed in the retained statement',acknowledgeProposedOnly:true,...over});
const account=(code:string,type:string,control='none',over:any={})=>({code,name:code,type,control,active:true,postable:true,parentCode:null,...over});
const chart=(over:any={})=>({accounts:[account('1000-BANK','asset','bank'),account('6100-FEES','expense'),account('7100-INTEREST','income'),account('1100-CLEARING','asset'),account('2100-CLEARING','liability')],...over});
const item=(amountCents='-100',over:any={})=>({key:itemKey,side:'bank',importVersionId:id(20),lineId:origin,externalId:'BANK-FEE-001',postedDate:'2026-10-10',date:'2026-10-10',description:'Observed fee',amountCents,carried:false,...over});
const disposition=(classification='bank_fee',over:any={})=>({itemKey,classification,reason:'Reviewed bank exception',followUpOn:'2026-10-15',...over});
const period=(over:any={})=>({startsOn:'2026-10-01',endsOn:'2026-10-31',requestedState:'open',...over});
const calculate=(d:any=adjustment(),p:any=policy(),i:any=item(),disp:any=disposition(),per:any=period(),end='2026-10-15')=>bankAdjustmentCalculation(d,{...p,bankAccountCode:'1000-BANK'},i,disp,per,end);

test('normalizes only the two declared input contracts and canonical references',()=>{
 assert.deepEqual(kinds,['policy','adjustment']);
 const p=normalizeBankAdjustment('policy',policy({treatments:[rule({code:'  ｂａｎｋ＿ｆｅｅ  '})]}));
 assert.equal(p.treatments[0].code,'BANK_FEE');assert.equal(p.treatments[0].offsetAccountCode,'6100-FEES');
 const a=normalizeBankAdjustment('adjustment',adjustment({treatmentCode:'bank_fee',reference:'  ｏｃｔ fee № 1  '}));
 assert.equal(a.treatmentCode,'BANK_FEE');assert.equal(a.reference,'OCT FEE NO 1');assert.equal(a.itemKey,itemKey);
 assert.deepEqual(normalizeBankAdjustment('policy',policy({enabled:false,authority:'',treatments:[]})).treatments,[]);
 assert.equal(normalizeBankAdjustment('adjustment',adjustment({acknowledgeProposedOnly:false})).acknowledgeProposedOnly,false);
});

test('rejects caller amounts, rows, unsupported fields, malformed references and duplicate rules',()=>{
 for(const extra of [{amountCents:'1'},{rows:[]},{productionPosting:true}])assert.throws(()=>normalizeBankAdjustment('adjustment',adjustment(extra)));
 assert.throws(()=>normalizeBankAdjustment('handoff',adjustment()));
 for(const reference of ['','x\ny','x\ty','x\u0085y','x'.repeat(201)])assert.throws(()=>normalizeBankAdjustment('adjustment',adjustment({reference})));
 for(const code of ['A B','A.B','x'.repeat(41),'X\t'])assert.throws(()=>normalizeBankAdjustment('policy',policy({treatments:[rule({code})]})));
 assert.throws(()=>normalizeBankAdjustment('policy',policy({treatments:[rule(),rule({code:'bank_fee'})]})));
 for(const over of [{enabled:'true'},{documents:[]},{documents:[proof,proof]},{bankPolicyVersionId:'invalid'},{treatments:[rule({classification:'transfer'})]},{treatments:[rule({direction:'credit'})]},{treatments:Array(101).fill(rule())}])assert.throws(()=>normalizeBankAdjustment('policy',policy(over)));
 for(const over of [{acknowledgeProposedOnly:1},{itemKey:'book:cash:'+id(20)},{itemKey:'bank:'+id(20)+':oops'},{accountingDate:'2026-02-30'},{reviewVersionId:'invalid'}])assert.throws(()=>normalizeBankAdjustment('adjustment',adjustment(over)));
});

test('treatments authorize only typed postable offsets and an active bank asset control',()=>{
 const rules=[rule(),rule({code:'FEE_REFUND',direction:'deposit'}),rule({code:'INTEREST_IN',classification:'interest',direction:'deposit',offsetAccountCode:'7100-INTEREST'}),rule({code:'INTEREST_OUT',classification:'interest'}),rule({code:'CORRECT_IN',classification:'source_correction',direction:'deposit',offsetAccountCode:'1100-CLEARING'}),rule({code:'CORRECT_OUT',classification:'source_correction',offsetAccountCode:'2100-CLEARING'})];
 assert.doesNotThrow(()=>validateBankTreatments(policy({treatments:rules}),chart(),'1000-BANK'));
 assert.doesNotThrow(()=>validateBankTreatments(policy({enabled:false,treatments:[]}),chart(),'1000-BANK'));
 for(const over of [{active:false},{postable:false},{type:'liability'},{control:'none'}])assert.throws(()=>validateBankTreatments(policy(),chart({accounts:[account('1000-BANK','asset','bank',over),...chart().accounts.slice(1)]}),'1000-BANK'));
 for(const over of [{active:false},{postable:false},{control:'ap'},{type:'cost_of_sales'},{type:'income'}])assert.throws(()=>validateBankTreatments(policy(),chart({accounts:[chart().accounts[0],account('6100-FEES','expense','none',over)]}),'1000-BANK'));
 for(const r of [rule({offsetAccountCode:'MISSING'}),rule({offsetAccountCode:'1000-BANK'}),rule({classification:'interest',direction:'deposit'}),rule({classification:'source_correction'}),rule({classification:'transfer'})])assert.throws(()=>validateBankTreatments(policy({treatments:[r]}),chart(),'1000-BANK'));
 for(const type of ['income','expense','equity','cost_of_sales'])assert.throws(()=>validateBankTreatments(policy({treatments:[rule({classification:'source_correction',offsetAccountCode:'1100-CLEARING'})]}),chart({accounts:[chart().accounts[0],account('1100-CLEARING',type)]}),'1000-BANK'));
});

test('a withdrawal fee derives exact balanced proposed rows and leaves every input unchanged',()=>{
 const args=[adjustment(),{...policy(),bankAccountCode:'1000-BANK'},item(),disposition(),period(),'2026-10-15'] as const,before=structuredClone(args);
 const result=bankAdjustmentCalculation(...args);
 assert.deepEqual(result,{currency:'USD',stage:'proposed_unposted',bankMovementCents:'-100',debitCents:'100',creditCents:'100',rows:[{accountCode:'1000-BANK',component:'bank',debitCents:'0',creditCents:'100'},{accountCode:'6100-FEES',component:'offset',debitCents:'100',creditCents:'0'}],treatment:rule()});
 assert.deepEqual(args,before);assert.equal('journalId' in result,false);assert.equal('resolved' in result,false);
});

test('interest deposits, interest withdrawals and declared fee refunds retain the correct signs',()=>{
 const cases=[{classification:'interest',direction:'deposit',amount:'250',account:'7100-INTEREST',bankDebit:'250',bankCredit:'0'},{classification:'interest',direction:'withdrawal',amount:'-35',account:'6100-FEES',bankDebit:'0',bankCredit:'35'},{classification:'bank_fee',direction:'deposit',amount:'80',account:'6100-FEES',bankDebit:'80',bankCredit:'0'}];
 for(const c of cases){const treatment=rule({classification:c.classification,direction:c.direction,offsetAccountCode:c.account}),r=calculate(adjustment(),policy({treatments:[treatment]}),item(c.amount),disposition(c.classification));assert.equal(r.bankMovementCents,c.amount);assert.deepEqual(r.rows[0],{accountCode:'1000-BANK',component:'bank',debitCents:c.bankDebit,creditCents:c.bankCredit});assert.deepEqual(r.rows[1],{accountCode:c.account,component:'offset',debitCents:c.bankCredit,creditCents:c.bankDebit});}
});

test('source correction clearing supports either bank direction without a reversal or general journal',()=>{
 for(const [amount,direction,offset] of [['500','deposit','1100-CLEARING'],['-500','withdrawal','2100-CLEARING']]){const r=calculate(adjustment(),policy({treatments:[rule({classification:'source_correction',direction,offsetAccountCode:offset})]}),item(amount),disposition('source_correction'));assert.equal(r.bankMovementCents,amount);assert.equal(r.debitCents,'500');assert.equal(r.creditCents,'500');assert.equal(r.rows[1].accountCode,offset);assert.equal('targetJournalId' in r,false);}
});

test('uses exact whole cents beyond JavaScript safe integers and rejects noncanonical source amounts',()=>{
 const r=calculate(adjustment(),policy(),item('-999999999999999999'));assert.equal(r.debitCents,'999999999999999999');assert.equal(r.creditCents,'999999999999999999');
 for(const amount of ['0','-0','001','-001','1.00','1e2','+1',' 1','9999999999999999999',100])assert.throws(()=>calculate(adjustment(),policy(),item(amount as string)));
});

test('requires exact canonical bank origin, matching reviewed classification and declared direction',()=>{
 for(const over of [{side:'book'},{key:'bank:'+id(21)+':'+origin},{importVersionId:id(21)},{lineId:'b'.repeat(64)},{date:'2026-10-09'},{postedDate:'2026-10-09'}])assert.throws(()=>calculate(adjustment(),policy(),item('-100',over)));
 assert.throws(()=>calculate(adjustment({itemKey:'bank:'+id(21)+':'+origin})));
 for(const classification of ['timing','transfer','duplicate_suspected','unidentified','interest'])assert.throws(()=>calculate(adjustment(),policy(),item(),disposition(classification)));
 assert.throws(()=>calculate(adjustment(),policy(),item(),disposition('bank_fee',{itemKey:'bank:'+id(21)+':'+origin})));
 assert.throws(()=>calculate(adjustment({treatmentCode:'MISSING'})));
 assert.throws(()=>calculate(adjustment(),policy({enabled:false})));
 assert.throws(()=>calculate(adjustment(),policy(),item('100')));
 assert.throws(()=>calculate(adjustment(),policy({treatments:[rule({direction:'deposit'})]})));
});

test('accounting date respects bank observation, selected review cutoff and open policy period',()=>{
 assert.equal(calculate(adjustment({accountingDate:'2026-10-10'})).bankMovementCents,'-100');
 assert.equal(calculate(adjustment({accountingDate:'2026-10-15'})).bankMovementCents,'-100');
 for(const day of ['2026-10-09','2026-10-16','2099-01-01'])assert.throws(()=>calculate(adjustment({accountingDate:day})));
 for(const per of [period({requestedState:'closed'}),period({startsOn:'2026-10-11'}),period({endsOn:'2026-10-09'}),period({startsOn:'2026-10-31',endsOn:'2026-10-01'})])assert.throws(()=>calculate(adjustment(),policy(),item(),disposition(),per));
 const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
 assert.throws(()=>calculate(adjustment({accountingDate:tomorrow}),policy(),item('-100',{date:tomorrow,postedDate:tomorrow}),disposition(),period({startsOn:tomorrow,endsOn:tomorrow}),tomorrow),/future dated/);
 assert.throws(()=>calculate(adjustment(),policy(),item(),disposition(),period(),'2026-02-30'));
});
