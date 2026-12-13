import assert from 'node:assert/strict';
import {writeBudget} from '../../dist/src/operating-budgets/service.js';
import {randomUUID} from 'node:crypto';
import {base,opening} from './operating-budgets-driver.mjs';

export async function searchPastTwoThousand(db,session){
  const permission=await db.owner.query("SELECT current_database()='roof_phase2a_test' AND shobj_description(oid,'pg_database')='roof_phase2a_synthetic' AS ok FROM pg_database WHERE datname=current_database()");
  assert.equal(permission.rows[0].ok,true);
  const records=[];
  for(let i=0;i<2003;i++){
    const data={...opening,title:'Synthetic monthly budget '+String(i).padStart(4,'0')};
    const {event}=await writeBudget(db.pool,session.ctx,{action:'create_budget',data},randomUUID());
    records.push({id:event.workbookId,title:data.title});
  }
  records.sort((a,b)=>a.id.localeCompare(b.id));
  const target=records.at(-1);
  const search=session.page.getByLabel('Find a budget',{exact:true});
  await search.fill(target.title);
  const [response]=await Promise.all([
    session.page.waitForResponse(r=>new URL(r.url()).pathname===base&&new URL(r.url()).searchParams.has('search')),
    session.page.getByRole('button',{name:'Search all budgets',exact:true}).click()
  ]);
  assert.equal(response.status(),200);
  assert.ok((await response.json()).items.some(row=>row.id===target.id));
  await session.page.getByRole('combobox',{name:'Budget workbooks',exact:true}).selectOption(target.id);
  await session.page.getByRole('heading',{name:target.title,exact:true}).waitFor();
}
