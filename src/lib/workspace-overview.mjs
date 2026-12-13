const production=['production:read','jobs:read','contracts:read','purchasing:read','material-receipts:read','delivery-resolution:read','documents:read'];
const field=[...production,'field:read'];
const costs=[...field,'completion:read','cost:read'];
const finance=[...costs,'handoff:read','finance:read','finance:entity'];

// Keep these gates at least as strict as destination UI and API read requirements.
// Financial destinations also check entity-wide branch scope on the server.
export const overviewWorkspaces=[
 {page:'Leads',label:'Leads',description:'Track prospects and follow-up.',grants:['leads:read']},
 {page:'Inspections',label:'Inspections',description:'Review site observations and checklists.',grants:['inspections:read']},
 {page:'Estimates',label:'Estimates',description:'Prepare and review versioned estimates.',grants:['estimates:read','inspections:read']},
 {page:'Jobs',label:'Jobs',description:'Open the customer, property and job record.',grants:['jobs:read']},
 {page:'Insurance claims',label:'Insurance claims',description:'Record claim details and observed insurer status.',grants:['claims:read','jobs:read']},
 {page:'Purchasing',label:'Purchasing',description:'Prepare material orders and review authorization.',grants:['purchasing:read','jobs:read','estimates:read','inspections:read','properties:read','customers:read']},
 {page:'Production',label:'Production',description:'Plan work packages and crew schedules.',grants:production},
 {page:'Field records',label:'Field records',description:'Record daily work and site observations.',grants:field},
 {page:'Job costs',label:'Job costs',description:'Review documented job costs and variances.',grants:costs},
 {page:'Accounting handoff',label:'Accounting handoff',description:'Prepare reviewed job-cost information.',grants:[...costs,'handoff:read']},
 {page:'Financial foundation',label:'Financial foundation',description:'Review accounting profiles and period controls.',grants:finance,entityScope:true},
 {page:'Bills & credits',label:'Bills & credits',description:'Prepare supplier bills and credits for review.',grants:[...finance,'payables:read'],entityScope:true},
 {page:'Customer billing',label:'Customer billing',description:'Prepare invoices and linked credits.',grants:[...finance,'billing:read','contracts:read','customers:read'],entityScope:true}
];
export const availableOverviewWorkspaces=grants=>{
 const set=new Set(Array.isArray(grants)?grants:[]);
 return overviewWorkspaces.filter(item=>item.grants.every(grant=>set.has(grant)));
};
export function overviewHealth(value){
 if(!value||value.service!=='roof-operational-api'||typeof value.scannerConfigured!=='boolean'||typeof value.realDataReady!=='boolean')return {scanner:'unknown',pilot:'unknown'};
 return {scanner:value.scannerConfigured?'configured':'not-configured',pilot:value.realDataReady?'reported-ready':'not-ready'};
}
export function localCalendarDay(date=new Date()){
 return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export function delayUntilNextLocalDay(date=new Date()){
 const next=new Date(date);next.setHours(24,0,1,0);return Math.max(1000,next.getTime()-date.getTime());
}
