const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const text=v=>typeof v==='string'&&v.trim().length>0;
const fail=()=>{throw Error('The work queue could not be verified. Refresh the queue.');};
export const dueChoices={overdue:'Overdue',today:'Due on comparison date',upcoming:'Upcoming',undated:'No date assigned'};
export function verifyProgramPage(page,ctx,{program,asOf,kind,due,limit,cursor}){
  if(page?.program!==program||page.asOf!==asOf||!day(asOf)||!page.kinds||Array.isArray(page.kinds)||
    !Object.entries(page.kinds).length||Object.entries(page.kinds).some(([k,v])=>!/^[a-z][a-z0-9_]*$/.test(k)||!text(v))||
    !Array.isArray(page.items)||page.items.length>limit||
    page.nextCursor!==null&&(!text(page.nextCursor)||page.nextCursor===cursor||page.items.length!==limit))fail();
  let previous='';
  for(const row of page.items){
    if(!row||![row.id,row.sourceEventId,row.sectionId,row.propertyId,row.branchId,row.sourceJobId,row.viewJobId].every(uuid)||
      !ctx.branchIds.includes(row.branchId)||!text(row.sectionName)||!text(row.sourceJobNumber)||!text(row.summary)||
      row.owner!==null&&!text(row.owner)||!Number.isSafeInteger(row.sectionNumber)||row.sectionNumber<1||
      !/^[a-f0-9]{64}$/.test(row.sourceSha256)||!Object.hasOwn(page.kinds,row.kind)||kind!=='all'&&row.kind!==kind||
      row.dueOn!==null&&!day(row.dueOn))fail();
    const status=row.dueOn===null?'undated':row.dueOn===asOf?'today':row.dueOn<asOf?'overdue':'upcoming';
    const order=(row.dueOn??'~')+'|'+row.kind+'\u0000'+row.id;
    if(status!==row.dueStatus||due!=='all'&&due!==status||previous&&previous>=order)fail();
    previous=order;
  }
  return page;
}
