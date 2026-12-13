import assert from 'node:assert/strict';
import {groupOpening} from '../../dist/tests/helpers/group-reporting-fixture.js';
import {base} from './group-reporting-driver.mjs';

export async function verifyWorkbookPages(f,user){
  const count=2003;
  const settled=(await f.db.owner.query("SELECT current_database()='roof_phase2a_test' AND shobj_description(oid,'pg_database')='roof_phase2a_synthetic' AS permitted FROM pg_database WHERE datname=current_database()")).rows[0];
  assert.equal(settled?.permitted,true);
  // The preparation uses the same command and hashing path that the form uses.
  const created=[];
  for(let i=0;i<count;i++){
    const e=await f.saveGroup('create_group',{...groupOpening,title:'March registered company '+String(i).padStart(4,'0')});
    created.push({id:e.workbookId,title:e.data.title});
  }
  created.sort((a,b)=>a.id.localeCompare(b.id));const last=created.at(-1),pages=new Set();
  const seen=response=>{const url=new URL(response.url());if(url.pathname===base&&url.searchParams.has('afterId'))pages.add(url.searchParams.get('afterId'));};
  user.page.on('response',seen);
  try{
    await user.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    await user.page.getByLabel('Find workbooks',{exact:true}).fill(last.title);
    await user.page.getByRole('button',{name:'Search all workbooks',exact:true}).click();
    const select=user.page.getByRole('combobox',{name:'Workbooks',exact:true});
    await select.locator('option[value="'+last.id+'"]').waitFor({state:'attached',timeout:180000});
    assert.ok(pages.size>=40,'Search should traverse all 2,002 preceding financial workbooks.');
    await select.selectOption(last.id);await user.page.getByRole('heading',{name:last.title,exact:true}).waitFor();
  }finally{user.page.off('response',seen);}
}
