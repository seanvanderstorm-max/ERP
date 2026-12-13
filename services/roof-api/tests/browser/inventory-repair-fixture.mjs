import {operationPin} from './inventory-operation-driver.mjs';
export const observed=(asset,description)=>({equipment:operationPin(asset),severity:'blocks_use',at:'2026-10-19T14:00:00Z',description,evidence:'Inspected and documented '+description});
export async function repaired(source,defect,number){
  const work=await source.save('open_equipment_repair',{defect:operationPin(defect),order:number,technicianId:source.counter.subject,at:'2026-10-20T08:00:00Z',scope:'Repair and document the observed defect.'});
  return source.save('complete_equipment_repair',{order:operationPin(work),at:'2026-10-20T11:00:00Z',partsCents:'3500',laborCents:'0',evidence:'Repair invoice '+number,work:'Verified replacement of defective component.'});
}
export async function condition(page,branchId,asset){
  const url=new URL('/v1/branches/'+branchId+'/equipment',page.url());url.searchParams.set('search',asset.result.asset.serial);
  const response=await page.request.get(url.href);if(response.status()!==200)throw Error(await response.text());
  const entry=(await response.json()).items.find(row=>row.equipment.recordId===asset.recordId);
  if(!entry)throw Error('Expected a single traceable equipment registration.');
  return entry.condition;
}
