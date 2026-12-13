import {groupDocument} from './fixture-group-doc.js';
import {groupOpening,groupPath,groupPin,groupReportingFixture} from './group-reporting-fixture.js';
import type {V} from '../../src/group-reporting/model.js';

export const groupSeedChart=[
 ['G-AR','Intercompany due from','asset'],['G-AP','Intercompany due to','liability'],['G-REV','Internal installation income','income'],['G-EXP','Internal installation cost','expense'],
 ['CASH','Operating cash','asset'],['EQUITY','Contributed capital','equity'],['SALES','External roof sales','income'],['COST','External job costs','cost_of_sales']
] as const;
const row=(code:string,label:string,debitCents:string,creditCents:string)=>({code,label,debitCents,creditCents});
export const parentTB=[row('P-AR','Due from subsidiary','1000000','0'),row('P-SVC','Roof installation income','0','1000000'),row('P-BANK','Cash','250000','0'),row('P-CAP','Capital','0','200000'),row('P-SALES','External sales','0','50000')];
export const sourceTB=[row('S-AP','Due to parent','0','1000000'),row('S-SVC','Roof installation purchased','1000000','0'),row('S-BANK','Cash','180000','0'),row('S-CAP','Capital','0','200000'),row('S-COST','External costs','20000','0')];
export const sourceMappings=[['P-AR','G-AR'],['P-SVC','G-REV'],['P-BANK','CASH'],['P-CAP','EQUITY'],['P-SALES','SALES'],['S-AP','G-AP'],['S-SVC','G-EXP'],['S-BANK','CASH'],['S-CAP','EQUITY'],['S-COST','COST']];
export const exchangeRef=(m:V)=>({id:m.id,sha256:m.sha256});
export type GroupFixture=Awaited<ReturnType<typeof groupReportingFixture>>;
export async function groupSeed(f:GroupFixture,through:string):Promise<V>{
 const t=through.slice(-1),v:V={},save=f.saveGroup;
 const advance=async(side:'group'|'source',action:string,d:V,user=side==='group'?'admin':'source')=>v[side]=await save(action,d,v[side],user);
 const messages=async(user='admin')=>(await f.get(groupPath+'/inbox?limit=100',user)).json().items as V[];
 v.group=await save('create_group',groupOpening);if(t==='A')return v;
 await advance('group','invite_entity',{entityId:f.source.entityId,legalName:'Texas Supply Subsidiary',ownershipBps:'10000',reason:'Wholly owned from inception.'});
 v.invitation=(await messages('source')).find(r=>r.fromWorkbookId===v.group.workbookId&&r.kind==='invitation');if(t==='B')return v;
 v.source=await save('accept_group_invitation',{invitation:exchangeRef(v.invitation),reason:'Source controller agrees.'},null,'sourceReviewer');if(t==='C')return v;
 await advance('group','set_reporting_calendar',{basis:'accrual',periodLabel:'March 2026',reason:'Common month end.'});if(t==='D')return v;
 for(const [code,label,classification] of groupSeedChart)await advance('group','define_group_account',{code,label,classification,reason:'Chart approved.'});
 if(t==='E')return v;
 for(const [localCode,groupCode] of sourceMappings)await advance('group','map_source_account',{entityId:localCode!.startsWith('P-')?f.admin.entityId:f.source.entityId,localCode,groupCode,reason:'Reviewed chart crosswalk.'});
 if(t==='F')return v;
 for(const [side,user,rows,key] of [['group',f.admin,parentTB,'parent'],['source',f.source,sourceTB,'source']] as const){
 const doc=await groupDocument(f.db.pool,user,key+'-trial', ['code,debit_cents,credit_cents',...rows.map(row=>[row.code,row.debitCents,row.creditCents].join(','))].join('\n'));
 v[key+'Document']=doc;
 v[key+'Balance']=await advance(side,'prepare_entity_balance',{legalName:key==='parent'?'Texas Roofing Parent':'Texas Supply Subsidiary',sourcePeriodStart:'2026-03-01',asOfOn:'2026-03-31',basis:'accrual',sourceReference:key+'-QB-Mar',evidenceKind:'private_document',evidence:doc,rows,reason:'Compared local balances to the signed report.'});
 }
 if(t==='G')return v;
 for(const [side,who,key] of [['group','reviewer','parent'],['source','sourceReviewer','source']] as const)v[key+'Cert']=await advance(side,'certify_entity_balance',{balance:groupPin(v[key+'Balance']),reason:'Second controller verified source.'},who);
 if(t==='H')return v;
 for(const [side,key] of [['group','parent'],['source','source']] as const)v[key+'Share']=await advance(side,'share_entity_balance',{certification:groupPin(v[key+'Cert']),reason:'Release this package to the parent.'});
 if(t==='I')return v;
 v.completeness=await advance('group','check_completeness',{reason:'Both companies reported.'});if(t==='J')return v;
 v.aggregate=await advance('group','aggregate_balances',{reason:'Consolidation before eliminations.'});if(t==='K')return v;
 v.seller=await advance('group','declare_intercompany',{peerEntityId:f.source.entityId,reference:'IC-10000',side:'seller',amountCents:'1000000',positionCode:'P-AR',activityCode:'P-SVC',date:'2026-03-10',reason:'March roof installation service.'});
 v.buyer=await advance('source','declare_intercompany',{peerEntityId:f.admin.entityId,reference:'IC-10000',side:'buyer',amountCents:'1000000',positionCode:'S-AP',activityCode:'S-SVC',date:'2026-03-10',reason:'March installation accepted.'});
 const claims=(await messages()).filter(r=>r.kind==='intercompany_assertion'&&r.toWorkbookId===v.group.workbookId);
 v.sellerMessage=claims.find(m=>m.payload.side==='seller');v.buyerMessage=claims.find(m=>m.payload.side==='buyer');if(t==='L')return v;
 v.match=await advance('group','match_reciprocal',{seller:exchangeRef(v.sellerMessage),buyer:exchangeRef(v.buyerMessage),reason:'Both source books agree.'});if(t==='M')return v;
 v.mismatch=await advance('group','review_mismatches',{reason:'Investigate any unmatched source.'});if(t==='N')return v;
 v.balanceElim=await advance('group','eliminate_reciprocal',{match:groupPin(v.match),reason:'Remove internal receivable and payable.'});if(t==='O')return v;
 v.serviceElim=await advance('group','eliminate_service',{match:groupPin(v.match),reason:'Remove internal income and expense.'});if(t==='P'||t==='Q')return v;
 v.adjustmentDocument=await groupDocument(f.db.pool,f.admin,'group-adjustment','account,debit_cents,credit_cents\nCOST,2500,0\nEQUITY,0,2500\n');
 v.adjustment=await advance('group','propose_adjustment',{label:'Group close accrual',evidence:v.adjustmentDocument,rows:[row('COST','Additional outside cost','2500','0'),row('EQUITY','Group equity opening adjustment','0','2500')],reason:'Documented group-only adjustment.'});if(t==='R')return v;
 v.adjustmentReview=await advance('group','approve_adjustment',{adjustment:groupPin(v.adjustment),reason:'Controller checked both group lines.'},'reviewer');return v;
}
