import type {V} from '../../src/operating-budgets/model.js';
import {definitions} from '../../src/operating-budgets/definitions.js';
import {budgetPin} from './fixture-budget.js';
export type BudgetOps={branchId:string;save:(action:string,data:V,head?:V|null,user?:string)=>Promise<V>};
type State={head:V|null;events:Record<string,V>};
const account=(code:string,label:string,classification:string)=>({code,label,classification,reason:'Controller account crosswalk.'});
const income=account('4000','Roofing service income','income');
export function budgetSample(phase:string,state:State,branchId:string):V{
  const ev=(p:string)=>budgetPin(state.events[p]!);
  const data=(()=>{
    switch(phase){
    case 'P9BA':return {title:'Texas annual operating budget',startMonth:'2026-01'};
    case 'P9BB':return {branchId};
    case 'P9BC':return {code:'SERVICE',label:'Roof service'};
    case 'P9BD':return income;
    case 'P9BE':return {line:'MAINT',label:'Maintenance renewals',account:'4000',branch:branchId,department:'SERVICE',annualCents:'120001'};
    case 'P9BF':return {code:'STORM',label:'Texas storm season',weights:[2000,1000,...Array(10).fill(700)]};
    case 'P9BG':return {lineRef:'MAINT',profile:'STORM'};
    case 'P9BH':return {lineRef:'MAINT',month:'2026-03',amountCents:'10000'};
    case 'P9BI':return {line:'NEW',label:'New reroofs',account:'4000',branch:branchId,department:'SERVICE',fromMonth:'2026-01',throughMonth:'2026-12',units:'10',unitPriceCents:'10000'};
    case 'P9BJ':return {line:'MATERIAL',label:'Shingles per reroof',account:'5000',lineRef:'NEW',unitCostCents:'6000'};
    case 'P9BK':return {line:'CREW',label:'Crew staffing',account:'6100',branch:branchId,department:'SERVICE',fromMonth:'2026-01',throughMonth:'2026-12',headcount:'2',monthlyPayCents:'300000'};
    case 'P9BL':return {line:'BURDEN',label:'Employer burden',account:'6100',lineRef:'CREW',rateBps:'1250'};
    case 'P9BM':return {line:'SHOP',label:'Shop occupancy',account:'6200',fromMonth:'2026-01',throughMonth:'2026-12',amountCents:'25000'};
    case 'P9BN':return {line:'LIFT',label:'Roofing lift',account:'1500',month:'2026-03',amountCents:'1200000'};
    case 'P9BO':return {line:'LIFT-DEP',label:'Lift depreciation',account:'6200',lineRef:'LIFT',fromMonth:'2026-03',lifeMonths:'12',salvageCents:'0'};
    case 'P9BP':return {lineRef:'SHOP'};
    case 'P9BQ':return {lineRef:'SHOP',allocations:[{branch:branchId,department:'SERVICE',weightBps:6000},{branch:branchId,department:'INSTALL',weightBps:4000}]};
    case 'P9BR':return {};
    case 'P9BS':return {report:ev('P9BR')};
    case 'P9BT':return {submission:ev('P9BS')};
    case 'P9BU':return {label:'Price and staffing sensitivity',baseline:ev('P9BT')};
    case 'P9BV':return {scenario:ev('P9BU'),changeBps:'1000'};
    case 'P9BW':return {scenario:ev('P9BU'),changeBps:'2000'};
    case 'P9BX':return {scenario:ev('P9BU'),changeBps:'-1000'};
    case 'P9BY':return {scenario:ev('P9BU')};
    default:throw Error('No fixture for '+phase);
    }
  })();
  return {...data,reason:'Reviewed synthetic roofing budget assumption for '+phase+'.'};
}
async function seed(phase:string,ops:BudgetOps,commitLast:boolean){
  const state:State={head:null,events:{}};
  for(const item of definitions){
    const p=item.phase;
    const extra=p==='P9BJ'?account('5000','Direct materials','cost_of_sales'):p==='P9BK'?account('6100','Crew and labor burden','expense'):p==='P9BM'?account('6200','Occupancy and depreciation','expense'):p==='P9BN'?account('1500','Lift equipment','asset'):null;
    if(extra)state.head=await ops.save('define_account',extra,state.head);
    if(p==='P9BQ')state.head=await ops.save('define_department',{code:'INSTALL',label:'Installation',reason:'Covered overhead department.'},state.head);
    const sample=budgetSample(p,state,ops.branchId),actor=p==='P9BT'?'reviewer':'admin';
    if(p===phase&&!commitLast)return {...state,sample,actor};
    state.head=await ops.save(item.action,sample,state.head,actor);state.events[p]=state.head;
    if(p===phase)return {...state,sample,actor};
  }
  throw Error('The requested budget fixture phase is unavailable.');
}
export const seedBudgetCase=(phase:string,ops:BudgetOps)=>seed(phase,ops,false);
export const seedBudgetThrough=(phase:string,ops:BudgetOps)=>seed(phase,ops,true);
