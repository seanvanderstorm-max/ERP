import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {groupReportingFixture,groupPin,groupOpening,groupPath} from './helpers/group-reporting-fixture.js';
import type {V} from '../src/group-reporting/model.js';
test('P9AA creates an isolated USD reporting period, retains its authority and replays only the identical request',async()=>{
 const f=await groupReportingFixture();try{const key=randomUUID(),first=await f.post('create_group',groupOpening,null,'admin',key);assert.equal(first.statusCode,201,first.body);
 const e=first.json().event,doc=(await f.get(groupPath+'/'+e.workbookId)).json();assert.equal(doc.workbook.currency,'USD');assert.equal(doc.workbook.parentEntityId,f.admin.entityId);assert.deepEqual(doc.workbook.periodEnd,'2026-03-31');assert.equal(doc.history.length,1);
 assert.equal((await f.post('create_group',groupOpening,null,'admin',key)).statusCode,200);
 assert.equal((await f.post('create_group',{...groupOpening,title:'Different'},null,'admin',key)).statusCode,409);
 assert.equal((await f.post('create_group',{...groupOpening,periodEnd:'2025-03-01'})).statusCode,400);
 assert.equal((await f.get(groupPath+'/'+e.workbookId,'source')).statusCode,404);assert.equal((await f.get(groupPath+'?limit=1','other')).json().items.length,0);assert.equal((await f.get(groupPath,'counter')).statusCode,403);
 }finally{await f.close();}});

test('P9AB addresses an invitation to one legal entity, masks other recipients, rejects duplicate invites and partial ownership',async()=>{
 const f=await groupReportingFixture();try{const group=await f.saveGroup('create_group',groupOpening),data={entityId:f.source.entityId,legalName:'Texas Roofing Supply',ownershipBps:'10000',reason:'Wholly owned since formation.'};
 assert.equal((await f.post('invite_entity',{...data,ownershipBps:'8000'},group)).statusCode,400);
 const invite=await f.saveGroup('invite_entity',data,group);assert.equal(invite.result.set.invitations[0].entityId,f.source.entityId);
 const received=(await f.get(groupPath+'/inbox','source')).json().items;assert.equal(received.length,1);assert.equal(received[0].sourceEvent.sha256,invite.sha256);
 assert.equal((await f.get(groupPath+'/inbox','other')).json().items.length,0);assert.equal((await f.post('invite_entity',data,invite)).statusCode,409);
 assert.equal((await f.get(groupPath+'/'+group.workbookId,'source')).statusCode,404);
 }finally{await f.close();}});

test('P9AC accepts an invitation exclusively in the named source entity and issues a parent-addressed acknowledgement',async()=>{
 const f=await groupReportingFixture();try{const group=await f.saveGroup('create_group',groupOpening),inv=await f.saveGroup('invite_entity',{entityId:f.source.entityId,legalName:'Subsidiary',ownershipBps:'10000',reason:'Affiliate.'},group);
 const msg=(await f.get(groupPath+'/inbox','source')).json().items[0],data={invitation:{id:msg.id,sha256:msg.sha256},reason:'Source controller accepts this period.'};
 assert.equal((await f.post('accept_group_invitation',data,null,'other')).statusCode,409);
 const source=await f.saveGroup('accept_group_invitation',data,null,'sourceReviewer');assert.notEqual(source.workbookId,group.workbookId);assert.equal(source.result.set.parentEntityId,f.admin.entityId);
 assert.equal((await f.get(groupPath+'/'+source.workbookId,'admin')).statusCode,404);
 const inbox=(await f.get(groupPath+'/'+inv.workbookId)).json().incoming;assert.equal(inbox[0].kind,'acceptance');assert.equal(inbox[0].fromWorkbookId,source.workbookId);
 assert.equal((await f.post('accept_group_invitation',data,null,'source')).statusCode,409);
 }finally{await f.close();}});

test('P9AD records a shared accrual calendar without altering the underlying local reporting period',async()=>{const f=await groupReportingFixture();try{
 const g=await f.saveGroup('create_group',groupOpening),d={basis:'accrual',periodLabel:'March 2026',reason:'Both companies close on March 31.'};
 assert.equal((await f.post('set_reporting_calendar',{...d,basis:'cash'},g)).statusCode,400);
 const saved=await f.saveGroup('set_reporting_calendar',d,g);assert.equal(saved.result.set.calendar.periodEnd,'2026-03-31');
 assert.equal((await f.post('set_reporting_calendar',d,saved)).statusCode,409);
 }finally{await f.close();}});

test('P9AE defines classified group accounts independently of entity charts and prevents a duplicate code',async()=>{const f=await groupReportingFixture();try{
 let g=await f.saveGroup('create_group',groupOpening);g=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'March',reason:'Common month.'},g);
 const d={code:'ic-ar',label:'Intercompany receivable',classification:'asset',reason:'Balance sheet.'},a=await f.saveGroup('define_group_account',d,g);
 assert.equal(a.result.set.accounts[0].code,'IC-AR');assert.equal((await f.post('define_group_account',{...d,code:'IC-AR'},a)).statusCode,409);
 assert.equal((await f.post('define_group_account',{...d,code:'X',classification:'unsupported'},a)).statusCode,400);
 }finally{await f.close();}});

test('P9AF maps a specific local entity account to an existing group account and rejects another entity identity',async()=>{const f=await groupReportingFixture();try{
 let g=await f.saveGroup('create_group',groupOpening);g=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'March',reason:'Common month.'},g);
 g=await f.saveGroup('define_group_account',{code:'1100',label:'Receivable',classification:'asset',reason:'Group chart.'},g);
 const d={entityId:f.admin.entityId,localCode:'A101',groupCode:'1100',reason:'Controller crosswalk.'};assert.equal((await f.post('map_source_account',{...d,entityId:f.source.entityId},g)).statusCode,409);
 assert.equal((await f.post('map_source_account',{...d,groupCode:'MISSING'},g)).statusCode,409);
 const mapped=await f.saveGroup('map_source_account',d,g);assert.equal(mapped.result.set.mappings[0].localCode,'A101');assert.equal((await f.post('map_source_account',d,mapped)).statusCode,409);
 }finally{await f.close();}});

test('P9AG retains a source balance, requires evidence for nonzero balances and rejects mismatched start date or unbalanced cents',async()=>{const f=await groupReportingFixture();try{
 let g=await f.saveGroup('create_group',groupOpening);g=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'March',reason:'Common reporting basis.'},g);
 const d={legalName:'Texas Parent',sourcePeriodStart:'2026-03-01',asOfOn:'2026-03-31',basis:'accrual',sourceReference:'QB March TB',evidenceKind:'new_company_zero',rows:[],reason:'Checked the books.'};
 const rows=[{code:'A',label:'Cash',debitCents:'5000',creditCents:'0'},{code:'E',label:'Equity',debitCents:'0',creditCents:'5000'}];
 assert.equal((await f.post('prepare_entity_balance',{...d,rows},g)).statusCode,400);
 assert.equal((await f.post('prepare_entity_balance',{...d,rows:rows.slice(0,1)},g)).statusCode,400);
 assert.equal((await f.post('prepare_entity_balance',{...d,sourcePeriodStart:'2026-01-01'},g)).statusCode,409);
 const {groupDocument}=await import('./helpers/fixture-group-doc.js'),evidence=await groupDocument(f.db.pool,f.admin,'march-balance','account,debit,credit\nA,5000,0\nE,0,5000\n');
 const saved=await f.saveGroup('prepare_entity_balance',{...d,rows,evidenceKind:'private_document',evidence},g);assert.equal(saved.result.totalDebitCents,'5000');assert.deepEqual(saved.data.evidence,evidence);
 const {withScope}=await import('../src/db/scope.js'),{scopedCashManifest}=await import('../src/cash/manifest.js');
 const recovered=await withScope(f.pool,f.admin,async c=>scopedCashManifest(c,f.admin),true);
 assert.ok(recovered.groupReporting?.workbooks.some(w=>w.events.some(e=>e.sha256===saved.sha256)));
 await withScope(f.db.owner,f.admin,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'documents:read') WHERE id=$1",[f.admin.subject]));
 assert.equal((await f.get(groupPath+'/'+g.workbookId)).statusCode,403);
 }finally{await f.close();}});

test('P9AH requires a different entity controller to certify the latest balanced source edition',async()=>{const f=await groupReportingFixture();try{
 let g=await f.saveGroup('create_group',groupOpening);g=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'March',reason:'Common reporting basis.'},g);
 const d={legalName:'Texas Parent',sourcePeriodStart:g.data.periodStart??'2026-03-01',asOfOn:'2026-03-31',basis:'accrual',sourceReference:'Start-up',evidenceKind:'new_company_zero',rows:[],reason:'No operations.'};const b=await f.saveGroup('prepare_entity_balance',d,g);
 const decision={balance:groupPin(b),reason:'Source reviewed.'};assert.equal((await f.post('certify_entity_balance',decision,b)).statusCode,409);
 const approved=await f.saveGroup('certify_entity_balance',decision,b,'reviewer');assert.equal(approved.result.totalCreditCents,'0');assert.equal((await f.post('certify_entity_balance',decision,approved,'reviewer')).statusCode,409);
 }finally{await f.close();}});

test('P9AI publishes only an independently certified balance packet to the addressed group, preserving private evidence boundaries',async()=>{const f=await groupReportingFixture();try{
 let g=await f.saveGroup('create_group',groupOpening);g=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'March',reason:'Monthly.'},g);
 const b=await f.saveGroup('prepare_entity_balance',{legalName:'Parent',sourcePeriodStart:'2026-03-01',asOfOn:'2026-03-31',basis:'accrual',sourceReference:'Zero',evidenceKind:'new_company_zero',rows:[],reason:'Pre-trading.'},g),cert=await f.saveGroup('certify_entity_balance',{balance:groupPin(b),reason:'Independently checked.'},b,'reviewer'),d={certification:groupPin(cert),reason:'Group report.'};
 const share=await f.saveGroup('share_entity_balance',d,cert);const inbox=(await f.get(groupPath+'/inbox')).json().items;assert.equal(inbox[0].payload.certification.sha256,cert.sha256);assert.equal(inbox[0].payload.totalDebitCents,'0');assert.equal((await f.get(groupPath+'/inbox','source')).json().items.length,0);assert.equal((await f.post('share_entity_balance',d,share)).statusCode,409);
 }finally{await f.close();}});

test('P9AJ identifies missing or unmapped company contributions and confirms two released balances covering a common period',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'H');
 let head=await f.saveGroup('check_completeness',{reason:'First coverage review.'},v.group);assert.equal(head.result.ready,false);assert.equal(head.result.issues.filter((x:V)=>x.code==='missing_balance').length,2);
 head=await f.saveGroup('share_entity_balance',{certification:groupPin(v.parentCert),reason:'Transmit parent.'},head);
 await f.saveGroup('share_entity_balance',{certification:groupPin(v.sourceCert),reason:'Transmit subsidiary.'},v.source,'source');
 head=await f.saveGroup('check_completeness',{reason:'Both packages received.'},head);assert.equal(head.result.ready,true);assert.equal(head.result.receivedCount,2);assert.equal(head.result.expectedCount,2);
 const originalInvite=(await f.get(groupPath+'/'+v.group.workbookId)).json().history.find((e:V)=>e.action==='invite_entity');
 assert.equal((await f.post('withdraw_invitation',{invitation:groupPin(originalInvite),reason:'Already opted in.'},head)).statusCode,409);
 let fresh=await f.saveGroup('create_group',{...groupOpening,title:'Corrected invitation test'});
 const inviteData={entityId:f.source.entityId,legalName:'Wrong spelling',ownershipBps:'10000',reason:'Proposed affiliate.'};
 const pending=await f.saveGroup('invite_entity',inviteData,fresh);
 const received=(await f.get(groupPath+'/inbox','source')).json().items.find((m:V)=>m.fromWorkbookId===fresh.workbookId&&m.kind==='invitation');
 fresh=await f.saveGroup('withdraw_invitation',{invitation:groupPin(pending),reason:'Correct legal name.'},pending);
 assert.equal((await f.post('accept_group_invitation',{invitation:{id:received.id,sha256:received.sha256},reason:'No longer valid.'},null,'sourceReviewer')).statusCode,409);
 fresh=await f.saveGroup('check_completeness',{reason:'Withdrawn peer excluded.'},fresh);assert.equal(fresh.result.expectedCount,1);
 fresh=await f.saveGroup('invite_entity',{...inviteData,legalName:'Correct legal name'},fresh);
 const newMsg=(await f.get(groupPath+'/inbox','source')).json().items.find((m:V)=>m.sourceEvent.sha256===fresh.sha256);
 const peer=await f.saveGroup('accept_group_invitation',{invitation:{id:newMsg.id,sha256:newMsg.sha256},reason:'Correct affiliation.'},null,'sourceReviewer');
 assert.equal(peer.result.set.legalName,'Correct legal name');
 }finally{await f.close();}});

test('P9AK aggregates two independently certified USD books with per-entity drilldown, keeping internal balances gross',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'I');assert.equal((await f.post('aggregate_balances',{reason:'Cannot skip the coverage review.'},v.group)).statusCode,409);
 const check=await f.saveGroup('check_completeness',{reason:'Rechecked current contributions.'},v.group),g=await f.saveGroup('aggregate_balances',{reason:'Unadjusted group balances.'},check);
 assert.equal(g.result.totals.debitCents,'2450000');assert.equal(g.result.totals.creditCents,'2450000');assert.equal(g.result.accounts.find((r:V)=>r.code==='CASH').sourceDebitCents,'430000');assert.equal(g.result.accounts.find((r:V)=>r.code==='G-REV').sourceCreditCents,'1000000');
 assert.equal(g.result.accounts.find((r:V)=>r.code==='CASH').entries.length,2);
 const opening={...v.parentBalance.data,evidenceKind:'new_company_zero',evidence:null,rows:[],sourceReference:'First day of own operations',reason:'Independent owner checked no legal balances.'};
 assert.equal((await f.post('prepare_entity_balance',opening,g)).statusCode,409);
 const fresh=await f.saveGroup('create_group',{...groupOpening,title:'RoofUs startup with no prior accounts'});
 const dated=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'First month',reason:'Actual fiscal month.'},fresh);
 const zero=await f.saveGroup('prepare_entity_balance',opening,dated);
 const signed=await f.saveGroup('certify_entity_balance',{balance:groupPin(zero),reason:'Second finance member checked the zero opening.'},zero,'reviewer');
 const disclosed=await f.saveGroup('share_entity_balance',{certification:groupPin(signed),reason:'Release native startup opening.'},signed);
 const coverage=await f.saveGroup('check_completeness',{reason:'Review native zero company.'},disclosed);
 const empty=await f.saveGroup('aggregate_balances',{reason:'No prior bookkeeping system.'},coverage);
 assert.equal(empty.result.totals.debitCents,'0');assert.equal(empty.result.totals.creditCents,'0');assert.equal(empty.result.sourceEditions.length,1);
 const rows=v.parentBalance.data.rows.map((r:V)=>({...r,debitCents:'0',creditCents:'0'}));
 const {groupDocument}=await import('./helpers/fixture-group-doc.js'),evidence=await groupDocument(f.db.pool,f.admin,'reversal-evidence',JSON.stringify(rows));
 const supported=await f.saveGroup('prepare_entity_balance',{...opening,sourceReference:'RoofUs controller worksheet tied to bank statement',rows,evidenceKind:'private_document',evidence},g);
 assert.equal(supported.result.totalDebitCents,'0');assert.equal(supported.data.evidence.sha256,evidence.sha256);
 }finally{await f.close();}});

test('P9AL attributes a $10,000 service to both legal books, pins the disclosed balance and prevents over-attribution',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'L');
 assert.equal(v.sellerMessage.payload.amountCents,'1000000');assert.equal(v.sellerMessage.payload.share.sha256,v.parentShare.sha256);assert.equal(v.buyerMessage.fromEntityId,f.source.entityId);
 const next={...v.seller.data,reference:'DOUBLE-CLAIM',amountCents:'1'};assert.equal((await f.post('declare_intercompany',next,v.group)).statusCode,409);
 assert.equal((await f.get(groupPath+'/'+v.source.workbookId)).statusCode,404);
 const head=await f.saveGroup('withdraw_intercompany',{declaration:groupPin(v.seller),reason:'Entered against the wrong service reference.'},v.group);
 assert.equal(head.result.state,'withdrawn');
 assert.equal((await f.post('withdraw_intercompany',{declaration:groupPin(v.seller),reason:'Duplicate withdrawal'},head)).statusCode,409);
 const corrected=await f.saveGroup('declare_intercompany',{...v.seller.data,reference:'CORRECTED-SERVICE',reason:'Reattributed to correct service.'},head);
 assert.equal(corrected.result.amountCents,'1000000');
 }finally{await f.close();}});

test('P9AM matches opposite legal entities and rejects swapped, repeated or mismatched exchange editions',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed,exchangeRef}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'L'),seller=exchangeRef(v.sellerMessage),buyer=exchangeRef(v.buyerMessage),d={seller,buyer,reason:'Agreed March service.'};
 assert.equal((await f.post('match_reciprocal',{...d,buyer:seller},v.group)).statusCode,409);assert.equal((await f.post('match_reciprocal',{...d,buyer:{...buyer,sha256:'0'.repeat(64)}},v.group)).statusCode,409);
 const match=await f.saveGroup('match_reciprocal',d,v.group);assert.equal(match.result.amountCents,'1000000');assert.equal((await f.post('match_reciprocal',d,match)).statusCode,409);
 assert.equal((await f.post('withdraw_intercompany',{declaration:groupPin(v.buyer),reason:'Previously confirmed.'},v.source,'source')).statusCode,409);
 }finally{await f.close();}});

test('P9AN identifies a one-cent mismatch and retains the original exception after a source correction',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'L');
 const changed=await f.saveGroup('declare_intercompany',{...v.buyer.data,amountCents:'999999',supersedes:groupPin(v.buyer),reason:'One cent short.'},v.source,'source');
 const bad=await f.saveGroup('review_mismatches',{reason:'Review discrepancy.'},v.group);assert.equal(bad.result.count,1);assert.ok(bad.result.rows[0].issues.includes('amount_mismatch'));assert.equal(bad.result.rows[0].buyerCents,'999999');
 await f.saveGroup('declare_intercompany',{...v.buyer.data,supersedes:groupPin(changed),reason:'Corrected the supporting amount.'},changed,'source');
 const corrected=await f.saveGroup('review_mismatches',{reason:'Repeat after correction.'},bad);
 assert.deepEqual(corrected.result.rows[0].issues,['confirmation_pending']);assert.equal((await f.get(groupPath+'/'+v.group.workbookId)).json().history.find((e:V)=>e.sha256===bad.sha256).result.rows[0].buyerCents,'999999');
 }finally{await f.close();}});

test('P9AO removes reciprocal balance sheet positions only in group layers and rejects a duplicate',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'O'),legs=v.balanceElim.result.elimination.legs;
 assert.deepEqual(legs.map((r:V)=>[r.groupCode,r.debitCents,r.creditCents]),[['G-AP','1000000','0'],['G-AR','0','1000000']]);
 assert.equal((await f.post('eliminate_reciprocal',{match:groupPin(v.match),reason:'Repeat'},v.group)).statusCode,409);
 const local=(await f.get(groupPath+'/'+v.source.workbookId,'source')).json().history.find((e:V)=>e.sha256===v.sourceBalance.sha256);
 assert.equal(local.data.rows.find((r:V)=>r.code==='S-AP').creditCents,'1000000');
 }finally{await f.close();}});

test('P9AP removes internal $10,000 income and cost without eliminating the external roofing sale or changing source books',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'P'),legs=v.serviceElim.result.elimination.legs;
 assert.deepEqual(legs.map((l:V)=>[l.groupCode,l.debitCents,l.creditCents]),[['G-REV','1000000','0'],['G-EXP','0','1000000']]);
 assert.equal(v.parentBalance.data.rows.find((l:V)=>l.code==='P-SALES').creditCents,'50000');assert.equal(v.sourceBalance.data.rows.find((l:V)=>l.code==='S-SVC').debitCents,'1000000');
 assert.equal((await f.post('eliminate_service',{match:groupPin(v.match),reason:'Repeat.'},v.group)).statusCode,409);
 }finally{await f.close();}});

test('P9AQ supports a partial settlement on both sides, rejects duplicate/overpaid amounts, and requires residual source balances',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),{settlementState}=await import('../src/group-reporting/settlements.js'),{loadGroup}=await import('../src/group-reporting/service.js'),{contributions}=await import('../src/group-reporting/contributions.js'),{withScope}=await import('../src/db/scope.js');
 const v=await groupSeed(f,'P'),base={reference:'IC-10000',settledOn:'2026-03-22',amountCents:'250000',sourceReference:'ACH-114',reason:'Partial funds cleared.'},sd={...base,side:'seller',peerEntityId:f.source.entityId,evidence:v.parentDocument};
 const pay=await f.saveGroup('record_settlement',sd,v.group),by={...base,side:'buyer',peerEntityId:f.admin.entityId,evidence:v.sourceDocument};
 assert.equal(pay.result.remainingCents,'750000');assert.equal(pay.result.grossActivityCents,'1000000');
 assert.equal((await f.post('record_settlement',sd,pay)).statusCode,409);assert.equal((await f.post('record_settlement',{...sd,sourceReference:'NEW',amountCents:'750001'},pay)).statusCode,409);
 const calc=()=>withScope(f.pool,f.admin,async c=>{const env=await loadGroup(c,f.admin,pay.workbookId);return settlementState(env,v.sellerMessage,v.buyerMessage,contributions(env).sourceEditions);},true);
 assert.ok((await calc()).issues.some((i:V)=>i.code==='settlement_counterparty'));
 const review={match:groupPin(v.match),reason:'Compare seller and buyer disclosures against the latest released trial balances.'};
 const oneSided=await f.saveGroup('review_settlement_reconciliation',review,pay);assert.equal(oneSided.result.ready,false);assert.equal(oneSided.result.settledCents,'0');assert.equal(oneSided.result.remainingCents,'1000000');
 assert.ok(oneSided.result.issues.some((i:V)=>i.code==='settlement_counterparty'));
 assert.equal((await f.post('review_settlement_reconciliation',review,v.source,'source')).statusCode,400);
 const sub=await f.saveGroup('record_settlement',by,v.source,'source');const done=await calc();assert.equal(done.remainingCents,'750000');assert.equal(done.issues.filter((i:V)=>i.code==='settlement_source_balances').length,2);
 const paired=await f.saveGroup('review_settlement_reconciliation',review,oneSided);assert.equal(paired.result.grossCents,'1000000');assert.equal(paired.result.settledCents,'250000');assert.equal(paired.result.remainingCents,'750000');assert.equal(paired.result.ready,false);assert.equal(paired.result.sourceEditions.length,2);
 const corrected=await f.saveGroup('record_settlement',{...sd,amountCents:'200000',supersedes:groupPin(pay),reason:'Corrected statement amount.'},paired);
 assert.equal((await calc()).matched.length,0);assert.equal((await f.post('record_settlement',{...sd,amountCents:'150000',supersedes:groupPin(pay)},corrected)).statusCode,409);
 const correctedBuyer=await f.saveGroup('record_settlement',{...by,amountCents:'200000',supersedes:groupPin(sub)},sub,'source');assert.equal((await calc()).remainingCents,'800000');
 assert.equal((await f.post('withdraw_intercompany',{declaration:groupPin(v.buyer),reason:'Payments still retained.'},correctedBuyer,'source')).statusCode,409);
 const undo={settlement:groupPin(corrected),evidence:v.parentDocument,reason:'Bank reference was for another transfer.'};
 const returnSeller=await f.saveGroup('withdraw_settlement',undo,corrected);assert.ok((await calc()).issues.some((i:V)=>i.code==='settlement_counterparty'));
 assert.equal((await f.post('withdraw_settlement',undo,returnSeller)).statusCode,409);
 await f.saveGroup('withdraw_settlement',{settlement:groupPin(correctedBuyer),evidence:v.sourceDocument,reason:'Counterparty confirmed transfer was reversed.'},correctedBuyer,'source');
 assert.equal((await calc()).settledCents,'0');assert.equal((await calc()).remainingCents,'1000000');
 const reversed=await f.saveGroup('review_settlement_reconciliation',review,returnSeller);assert.equal(reversed.result.ready,false);assert.equal(reversed.result.settledCents,'0');assert.equal(reversed.result.issues.filter((i:V)=>i.code==='settlement_source_balances').length,2);
 const second=await groupSeed(f,'K'),groupId=second.group.workbookId;
 const enter=async(side:'group'|'source',action:string,d:V,user=side==='group'?'admin':'source')=>second[side]=await f.saveGroup(action,d,second[side],user);
 for(const [reference,amountCents] of [['IC-A','600000'],['IC-B','400000']]){
  for(const side of ['group','source'] as const){const parent=side==='group';await enter(side,'declare_intercompany',{reference,amountCents,peerEntityId:parent?f.source.entityId:f.admin.entityId,side:parent?'seller':'buyer',date:'2026-03-05',positionCode:parent?'P-AR':'S-AP',activityCode:parent?'P-SVC':'S-SVC',reason:'Separate service within shared control account.'});}
 }
 for(const [reference,amountCents] of [['IC-A','100000'],['IC-B','200000']]){
  for(const side of ['group','source'] as const){const parent=side==='group';await enter(side,'record_settlement',{reference,amountCents,peerEntityId:parent?f.source.entityId:f.admin.entityId,side:parent?'seller':'buyer',settledOn:'2026-03-23',sourceReference:'BANK-'+reference,evidence:parent?second.parentDocument:second.sourceDocument,reason:'Bank cleared separate service.'});}
 }
 assert.equal((await f.post('record_settlement',{reference:'IC-B',side:'seller',peerEntityId:f.source.entityId,settledOn:'2026-03-23',amountCents:'100',sourceReference:'BANK-IC-A',evidence:second.parentDocument,reason:'Cannot duplicate the same transfer.'},second.group)).statusCode,409);
 const {groupDocument}=await import('./helpers/fixture-group-doc.js');
 for(const side of ['group','source'] as const){const parent=side==='group',key=parent?'parent':'source';
  const changed=second[key+'Balance'].data.rows.map((r:V)=>{if(r.code==='P-AR')return {...r,debitCents:'700000'};if(r.code==='S-AP')return {...r,creditCents:'700000'};
   if(r.code==='P-BANK')return {...r,debitCents:'550000'};if(r.code==='S-BANK')return {...r,debitCents:'0',creditCents:'120000'};return r;});
  const evidence=await groupDocument(f.db.pool,parent?f.admin:f.source,key+'-cleared-balances',JSON.stringify(changed));
  const revised=await enter(side,'prepare_entity_balance',{...second[key+'Balance'].data,rows:changed,evidence,sourceReference:key+'-reconciled-March'});
  const checked=await enter(side,'certify_entity_balance',{balance:groupPin(revised),reason:'Both bank settlements included.'},parent?'reviewer':'sourceReviewer');
  await enter(side,'share_entity_balance',{certification:groupPin(checked),reason:'Disclose supported residual.'});
 }
 await withScope(f.pool,f.admin,async c=>{const env=await loadGroup(c,f.admin,groupId),packets=contributions(env).sourceEditions;
  for(const [reference,residual] of [['IC-A','500000'],['IC-B','200000']]){const docs=env.incoming.filter(m=>m.kind==='intercompany_assertion'&&m.payload.reference===reference);
   const s=settlementState(env,docs.find(m=>m.payload.side==='seller')!,docs.find(m=>m.payload.side==='buyer')!,packets);assert.equal(s.remainingCents,residual);assert.deepEqual(s.issues,[]);}
 },true);
 }finally{await f.close();}});

test('P9AR prepares a document-supported balanced group adjustment and rejects one-cent differences or duplicate references',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),v=await groupSeed(f,'R'),a=v.adjustment;
 assert.equal(a.result.totalDebitCents,'2500');assert.equal(a.result.state,'pending');assert.equal(a.data.evidence.sha256,v.adjustmentDocument.sha256);
 assert.equal((await f.post('propose_adjustment',{...a.data,label:'OTHER',rows:[{...a.data.rows[0],debitCents:'2501'},a.data.rows[1]]},v.group)).statusCode,400);
 assert.equal((await f.post('propose_adjustment',a.data,v.group)).statusCode,409);assert.equal(v.sourceBalance.result.totalDebitCents,'1200000');
 }finally{await f.close();}});

test('P9AS demands independent adjustment approval and preserves both original $10,000 legal-entity books',async()=>{const f=await groupReportingFixture();try{
 const {groupSeed}=await import('./helpers/fixture-group-reporting.js'),{reportBasis}=await import('../src/group-reporting/report-basis.js'),{loadGroup}=await import('../src/group-reporting/service.js'),{withScope}=await import('../src/db/scope.js'),v=await groupSeed(f,'R'),d={adjustment:groupPin(v.adjustment),reason:'Independent controller review.'};
 assert.equal((await f.post('approve_adjustment',d,v.group)).statusCode,409);
 const reviewed=await f.saveGroup('approve_adjustment',d,v.group,'reviewer');assert.equal((await f.post('approve_adjustment',d,reviewed,'reviewer')).statusCode,409);
 const result=await withScope(f.pool,f.admin,async c=>reportBasis(await loadGroup(c,f.admin,reviewed.workbookId)),true);
 assert.equal(result.ready,true,JSON.stringify(result.issues));assert.equal(result.accounts.find((r:V)=>r.code==='G-AR').balanceDebitCents,'0');assert.equal(result.accounts.find((r:V)=>r.code==='G-REV').balanceCreditCents,'0');assert.equal(result.accounts.find((r:V)=>r.code==='COST').balanceDebitCents,'22500');
 assert.equal(result.accounts.find((r:V)=>r.code==='CASH').balanceDebitCents,'430000');assert.equal(v.parentBalance.data.rows.find((r:V)=>r.code==='P-AR').debitCents,'1000000');
 const bad=await f.saveGroup('propose_adjustment',{...v.adjustment.data,label:'Returned proposal',reason:'Entered in error.'},reviewed);
 const reject={adjustment:groupPin(bad),reason:'Unsupported proposed classification.'};
 assert.equal((await f.post('reject_adjustment',reject,bad)).statusCode,409);
 const rejected=await f.saveGroup('reject_adjustment',reject,bad,'reviewer');
 assert.equal((await f.post('approve_adjustment',reject,rejected,'reviewer')).statusCode,409);
 const after=await withScope(f.pool,f.admin,async c=>reportBasis(await loadGroup(c,f.admin,rejected.workbookId)),true);
 assert.equal(after.ready,true);assert.equal(after.adjustments.length,1);assert.equal(result.basisSha256,after.basisSha256);
 const replacement=await f.saveGroup('propose_adjustment',{...bad.data,replaces:groupPin(bad),reason:'Resubmitted with retained prior decision.'},rejected);
 const changed=await f.saveGroup('map_source_account',{entityId:f.admin.entityId,localCode:'P-BANK',groupCode:'G-AR',reason:'New reporting crosswalk.'},replacement);
 assert.equal((await f.post('approve_adjustment',{adjustment:groupPin(replacement),reason:'Stale review.'},changed,'reviewer')).statusCode,409);
 const {verifyWithdrawnServices}=await import('./helpers/fixture-group-withdrawal.js');await verifyWithdrawnServices(f);
 }finally{await f.close();}});

test('P9AT reconciles gross source postings, consolidation eliminations, reviewed adjustments and the closing trial',async()=>{
  const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
  const f=await groupReportingFixture();try{
    const {trial}=await groupCloseCase(f);
    const r=trial.result.report;
    assert.equal(r.currency,'USD');assert.equal(r.debitCents,r.creditCents);assert.match(r.reportSha256,/^[a-f0-9]{64}$/);
    assert.ok(r.rows.length>=5);assert.equal(new Set(r.sourceEditions.map((s:V)=>s.fromEntityId)).size,2);
    for(const layer of ['source','elimination','adjustment']){
      assert.equal(r.controls[layer].debitCents,r.controls[layer].creditCents);
      assert.ok(BigInt(r.controls[layer].debitCents)>0n,layer+' has posted amounts');
    }
    assert.ok(BigInt(r.controls.elimination.debitCents)>=1000000n);
    const expected=String(r.rows.reduce((sum:bigint,line:V)=>sum+BigInt(line.debitCents),0n));
    assert.equal(r.debitCents,expected);
    assert.equal((await f.get(groupPath+'/'+trial.workbookId,'source')).statusCode,404);
    let empty=await f.saveGroup('create_group',{...groupOpening,title:'Day one parent-only report'});
    empty=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'March 2026',reason:'Common reporting period.'},empty);
    const zero=await f.saveGroup('prepare_entity_balance',{legalName:'New Texas Roofing Entity',sourcePeriodStart:'2026-03-01',asOfOn:'2026-03-31',
      basis:'accrual',sourceReference:'Day one zero declaration',evidenceKind:'new_company_zero',rows:[],reason:'No opening accounts or balances yet.'},empty);
    const cert=await f.saveGroup('certify_entity_balance',{balance:groupPin(zero),reason:'Confirmed no balances existed.'},zero,'reviewer');
    const shared=await f.saveGroup('share_entity_balance',{certification:groupPin(cert),reason:'Release the first zero report.'},cert);
    const checked=await f.saveGroup('check_completeness',{reason:'Parent only, zero reporting period.'},shared);
    const gross=await f.saveGroup('aggregate_balances',{reason:'No source amounts.'},checked);
    const first=await f.saveGroup('build_adjusted_group_trial',{reason:'First trial balance at zero.'},gross);
    assert.deepEqual([first.result.report.rows,first.result.report.debitCents,first.result.report.creditCents],[[],'0','0']);
  }finally{await f.close();}
});

test('P9AU balances group assets against liabilities and equity with current earnings included once',async()=>{
  const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
  const f=await groupReportingFixture();try{
    const {trial,balanceSheet}=await groupCloseCase(f,'U'),s=balanceSheet!.result.statement;
    assert.equal(s.trialSha256,trial.result.report.reportSha256);assert.equal(s.differenceCents,'0');
    assert.deepEqual([s.assetsCents,s.liabilitiesCents,s.equityBeforeEarningsCents,s.currentEarningsCents,s.equityCents],['430000','0','402500','27500','430000']);
    assert.equal(BigInt(s.assetsCents),BigInt(s.liabilitiesCents)+BigInt(s.equityCents));
    const earnings=trial.result.report.rows.filter((r:V)=>['income','cost_of_sales','expense'].includes(r.classification))
      .reduce((n:bigint,r:V)=>n+BigInt(r.creditCents)-BigInt(r.debitCents),0n);
    assert.equal(s.currentEarningsCents,String(earnings));
    assert.equal(BigInt(s.equityCents),BigInt(s.equityBeforeEarningsCents)+earnings);
    assert.equal((await f.post('prepare_group_balance_sheet',{trial:{...groupPin(trial),sha256:'a'.repeat(64)},reason:'Wrong trial.'},balanceSheet)).statusCode,409);
  }finally{await f.close();}
});

test('P9AV removes internal income and expense while preserving outside revenue and tying net income to current earnings',async()=>{
  const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
  const f=await groupReportingFixture();try{
    const {trial,balanceSheet,incomeStatement}=await groupCloseCase(f,'V'),s=incomeStatement!.result.statement;
    assert.equal(s.trialSha256,trial.result.report.reportSha256);
    assert.deepEqual([s.revenueCents,s.costOfSalesCents,s.grossProfitCents,s.netIncomeCents],['50000','22500','27500','27500']);
    assert.equal(BigInt(s.netIncomeCents),BigInt(s.revenueCents)-BigInt(s.expenseCents));
    assert.equal(BigInt(s.grossProfitCents),BigInt(s.revenueCents)-BigInt(s.costOfSalesCents));
    assert.equal(s.netIncomeCents,balanceSheet!.result.statement.currentEarningsCents);
    assert.ok(s.income.some((x:V)=>BigInt(x.eliminationCents)<0n));
    assert.ok([...s.costOfSales,...s.expenses].some((x:V)=>BigInt(x.eliminationCents)<0n));
    const detail=(await f.get(groupPath+'/'+incomeStatement!.workbookId)).json();
    assert.deepEqual(detail.history[incomeStatement!.revision-1].result.statement,s);
  }finally{await f.close();}
});

test('P9AW reconstructs the exact source and elimination components supporting a selected consolidated account',async()=>{
  const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
  const f=await groupReportingFixture();try{
    const {trial,head}=await groupCloseCase(f,'V'),row=trial.result.report.rows.find((x:V)=>BigInt(x.eliminationDebitCents)>0n&&x.classification==='income');
    assert.ok(row);
    const input={trial:groupPin(trial),accountCode:row.code,reason:'Trace the internal service revenue to both of its supporting layers.'};
    const saved=await f.saveGroup('trace_group_account',input,head),trace=saved.result.trace;
    assert.equal(trace.code,row.code);assert.equal(trace.trialSha256,trial.result.report.reportSha256);
    assert.ok(trace.entries.some((e:V)=>e.layer==='source'));assert.ok(trace.entries.some((e:V)=>e.layer==='elimination'));assert.ok(trace.sourceEditions.length);
    assert.equal(BigInt(trace.netDebitCents),trace.entries.reduce((n:bigint,e:V)=>n+BigInt(e.debitCents)-BigInt(e.creditCents),0n));
    assert.equal((await f.post('trace_group_account',{...input,accountCode:'NO-SUCH-ACCOUNT'},saved)).statusCode,409);
  }finally{await f.close();}
});

test('P9AX independently decides an exact close and rejects self-approval, stale statements and second decisions',async()=>{
  const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
  const f=await groupReportingFixture();try{
    const {seed,trial,balanceSheet,incomeStatement,prepared}=await groupCloseCase(f,'X');
    const data={prepared:groupPin(prepared!),decision:'approve',reason:'Independent reporting close review.'};
    assert.equal((await f.post('review_group_close',data,prepared)).statusCode,409);
    const changed=await f.saveGroup('build_adjusted_group_trial',{reason:'Second trial edition.'},prepared);
    assert.equal((await f.post('prepare_group_close',{trial:groupPin(changed),balanceSheet:groupPin(balanceSheet!),incomeStatement:groupPin(incomeStatement!),reason:'Mixed editions'},changed)).statusCode,409);
    const approved=await f.saveGroup('review_group_close',data,changed,'reviewer');
    assert.notEqual(approved.actor,prepared!.actor);assert.equal(approved.result.packetSha256,prepared!.result.packet.packetSha256);
    assert.equal((await f.post('review_group_close',{...data,decision:'request_changes'},approved,'reviewer')).statusCode,409);
    const alternative=await f.saveGroup('prepare_group_close',{trial:groupPin(trial),balanceSheet:groupPin(balanceSheet!),incomeStatement:groupPin(incomeStatement!),reason:'Report resubmission'},approved);
    const sentBack=await f.saveGroup('review_group_close',{prepared:groupPin(alternative),decision:'request_changes',reason:'Please supply a clearer controller note.'},alternative,'reviewer');
    assert.equal(sentBack.result.decision,'request_changes');
    const unresolved=await f.saveGroup('assess_group_ownership',{trial:groupPin(trial),subsidiaryId:f.source.entityId,treatment:'unresolved_complex',reason:'Unresolved purchase-price allocation.'},sentBack);
    assert.equal((await f.post('prepare_group_close',{trial:groupPin(trial),balanceSheet:groupPin(balanceSheet!),incomeStatement:groupPin(incomeStatement!),reason:'Cannot close yet.'},unresolved)).statusCode,409);
    const {verifyBookValue}=await import('./helpers/fixture-group-ownership.js');
    const first=await verifyBookValue(f,seed,unresolved);
    const {verifySharedInvestment}=await import('./helpers/fixture-group-shared-investment.js');
    await verifySharedInvestment(f,seed,first);
  }finally{await f.close();}
  // The release suite reuses this same isolated database for the next independent web test.
  const {setupDatabase}=await import('./helpers/database.js'),reset=await setupDatabase();
  await reset.close();
});

test('P9AY downloads spreadsheet-safe approved statements and denies an otherwise authorized reader after export access is removed',async()=>{
  const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
  const {createHash}=await import('node:crypto'),{withScope}=await import('../src/db/scope.js');
  const f=await groupReportingFixture();try{
    const {approval,head,incomeStatement,balanceSheet}=await groupCloseCase(f,'Y','=2+2,"TX"');
    const data={approval:groupPin(approval!),reason:'Export the approved consolidated statements.'};
    const record=await f.saveGroup('request_group_export',data,head);
    const path=groupPath+'/'+record.workbookId+'/exports/'+record.revision+'.csv?sha256=';
    const response=await f.get(path+record.sha256);
    assert.equal(response.statusCode,200,response.body);assert.match(String(response.headers['content-type']),/^text\/csv/);
    assert.match(String(response.headers['cache-control']),/no-store/);
    assert.equal(createHash('sha256').update(response.rawPayload).digest('hex'),record.result.csvSha256);
    const rows=response.body.trimEnd().split('\r\n');assert.equal(rows.length-1,record.result.rowCount);
    assert.ok(rows.some(row=>row.includes(',"Net income",,,'+incomeStatement!.result.statement.netIncomeCents+',')));
    assert.ok(rows.some(row=>row.includes(',"Total assets",,,'+balanceSheet!.result.statement.assetsCents+',')));
    assert.equal((await f.get(path+'e'.repeat(64))).statusCode,409);assert.equal((await f.get(path+record.sha256,'source')).statusCode,404);
    assert.ok(rows[1]!.startsWith('"\'=2+2,""TX"""'));
    await withScope(f.db.owner,f.admin,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'finance:export') WHERE id=$1",[f.admin.subject]));
    assert.equal((await f.get(groupPath+'/'+record.workbookId)).statusCode,200);assert.equal((await f.get(path+record.sha256)).statusCode,403);
  }finally{await f.close();}
});

test('P9AZ reproduces a sealed close after a fresh source package and later reporting edits, verifies each account, and isolates the source books',async()=>{
  const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
  const f=await groupReportingFixture();try{
    const {approval,head,seed}=await groupCloseCase(f,'Y'),data={approval:groupPin(approval!),reason:'Seal an exact controller-approved group report.'};
    const sealed=await f.saveGroup('seal_group_close',data,head,'reviewer');
    const path=groupPath+'/'+sealed.workbookId+'/reconciliation/'+sealed.revision+'?sha256=';
    const original=await f.get(path+sealed.sha256);
    assert.equal(original.statusCode,200,original.body);assert.equal(original.json().verified,true);
    assert.equal(original.json().seal.sha256,sealed.sha256);assert.equal(original.json().approval.sha256,approval!.sha256);
    assert.equal(original.json().evidenceSha256,sealed.result.evidenceSha256);assert.equal(original.json().traces.length,sealed.result.accountCount);
    assert.equal((await f.get(path+'b'.repeat(64))).statusCode,409);assert.equal((await f.get(path+sealed.sha256,'source')).statusCode,404);
    assert.equal((await f.post('seal_group_close',data,sealed,'reviewer')).statusCode,409);
    const before=(await f.get(groupPath+'/'+seed.source.workbookId,'source')).json();
    const latest=before.latest;
    const {groupDocument}=await import('./helpers/fixture-group-doc.js');
    const rows=seed.sourceBalance.data.rows.map((r:V)=>r.code==='S-BANK'?{...r,debitCents:'181000'}:
      r.code==='S-COST'?{...r,debitCents:'19000'}:r);
    const evidence=await groupDocument(f.db.pool,f.source,'source-corrected', ['code,debit,credit',...rows.map((r:V)=>[r.code,r.debitCents,r.creditCents].join(','))].join('\n'));
    const source=await f.saveGroup('prepare_entity_balance',{...seed.sourceBalance.data,rows,evidence,sourceReference:'Later source version',reason:'Separate reissued source balance.'},latest,'source');
    const cert=await f.saveGroup('certify_entity_balance',{balance:groupPin(source),reason:'Independently reviewed the later version.'},source,'sourceReviewer');
    await f.saveGroup('share_entity_balance',{certification:groupPin(cert),reason:'Deliver the later native source version.'},cert,'source');
    const later=await f.saveGroup('define_group_account',{code:'NEW-ASSET',label:'New reporting account',classification:'asset',reason:'Later group activity.'},sealed);
    assert.ok(later.revision>sealed.revision);assert.deepEqual((await f.get(path+sealed.sha256)).json(),original.json());
    const coverage=await f.saveGroup('check_completeness',{reason:'Check the two new source positions.'},later);
    const gross=await f.saveGroup('aggregate_balances',{reason:'Aggregate the new source editions.'},coverage);
    const current=await f.saveGroup('build_adjusted_group_trial',{reason:'Rebuild against the newly released source edition.'},gross);
    const next=await f.saveGroup('prepare_group_income_statement',{trial:groupPin(current),reason:'Compare the amended group income.'},current);
    assert.equal(next.result.statement.netIncomeCents,'28500');assert.equal(original.json().income.netIncomeCents,'27500');
    assert.deepEqual((await f.get(path+sealed.sha256)).json(),original.json());
    const after=(await f.get(groupPath+'/'+source.workbookId,'source')).json();
    assert.deepEqual(after.history.slice(0,before.history.length),before.history);
    assert.equal((await f.get(groupPath+'/'+source.workbookId)).statusCode,404);
  }finally{await f.close();}
});
