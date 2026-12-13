import {randomUUID} from 'node:crypto';
import {fileHead} from './depreciation-file.js';
import {externalControlFixture} from './wip-external-control.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const itemPath='/wip-workpaper/reconciling-items';
export const openItem=(s:V,date:string)=>({action:'open_reconciling_item',expectedRevision:0,expectedSha256:null,cutoff:s.cutoff,controlRevision:s.control.revision,controlSha256:s.control.sha256,
  owner:'Tonya, controller',dueDate:'2025-11-09',date,evidenceRequest:'Obtain general ledger adjustment detail for the $15.37 variance.',reason:'The external control and independently accepted position differ.'});
export const resolveItem=(e:V,date:string)=>({action:'resolve_reconciling_item',...fileHead(e),date,kind:'reconciled',evidence:{kind:'external_reference',reference:'Reviewed controller reconciliation and ledger detail',sha256:'d'.repeat(64)},
  reason:'The difference was traced and the subsequent dated report confirms its disposition.'});
export async function reconcilingFixture(){
  const f=await externalControlFixture();try{
    const c=await f.reviewControl(await f.prepareControl()),list=async(cutoff=f.cutoff,status='all',who='writer')=>(await f.get(itemPath+'?cutoff='+cutoff+'&status='+status,who)).json();
    const open=async(date=f.cutoff)=>wipSaved(await f.post(itemPath,openItem(await list(),date)));
    const resolve=async(e:V,date:string)=>wipSaved(await f.post(itemPath+'/'+e.itemId,resolveItem(e,date),randomUUID(),'reviewer'));
    return {...f,compared:c,I:itemPath,listItems:list,openItem:open,resolveItem:resolve};
  }catch(e){await f.close();throw e;}
}
