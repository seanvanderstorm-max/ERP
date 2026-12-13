import {groupOpening,groupPin,groupReportingFixture} from './group-reporting-fixture.js';
import {groupDocument} from './fixture-group-doc.js';
export async function certifiedStartup(db:NonNullable<Parameters<typeof groupReportingFixture>[0]>,zero=true){
 const f=await groupReportingFixture(db);try{const g=await f.saveGroup('create_group',groupOpening),calendar=await f.saveGroup('set_reporting_calendar',{basis:'accrual',periodLabel:'March',reason:'Company calendar.'},g);
 const docs=zero?{}:{evidence:await groupDocument(f.pool,f.admin,'opening','code,amount\nAR,100\nAP,60\nBANK1,80\nBANK2,20\nEQUITY,140')};
 const rows=zero?[]:[['AR','10000','0'],['AP','0','6000'],['BANK1','8000','0'],['BANK2','2000','0'],['EQUITY','0','14000']].map(([code,debitCents,creditCents])=>({code,label:code,debitCents,creditCents}));
 const b=await f.saveGroup('prepare_entity_balance',{...docs,legalName:'Texas operating company',sourcePeriodStart:groupOpening.periodStart,asOfOn:groupOpening.periodEnd,basis:'accrual',sourceReference:zero?'Signed company formation declaration':'March control workbook',evidenceKind:zero?'new_company_zero':'private_document',rows,reason:'Original company control.'},calendar);
 const cert=await f.saveGroup('certify_entity_balance',{balance:groupPin(b),reason:'Checked source independently.'},b,'reviewer');return {...f,cert};
 }catch(e){await f.close();throw e;}}
