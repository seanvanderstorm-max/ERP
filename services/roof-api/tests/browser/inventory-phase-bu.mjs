import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment} from './inventory-equipment-fixture.mjs';
import {seedBooking} from './inventory-production-fixture.mjs';
import {seedEquipmentScale} from './inventory-equipment-scale.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {branchA2Id} from '../../dist/tests/helpers/principals.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const scale=await seedEquipmentScale(source),plan=scale.planPin,equipment=await seedEquipment(source);
    const first=await seedBooking(source,equipment,plan),overlap=await seedBooking(source,equipment,plan,'2026-10-20T14:00:00Z','2026-10-20T16:00:00Z');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const approved=await submitOperation(view,'approve_equipment_booking',{booking:first,reason:'Confirmed the dedicated lift for this crew.'});
    assert.equal(approved.status,'approved');assert.deepEqual(approved.data.booking,operationPin(first));
    await checkOperationResult(view,approved,{},[approved.result.start,approved.result.end]);
    await submitOperation(view,'approve_equipment_booking',{booking:overlap,reason:'Conflicting additional crew window.'},409);
    const site=new URL(scale.equipmentPath,page.url());
    const tail=new URL(site);tail.search=new URLSearchParams({afterId:scale.idAt(2000),limit:'50'});
    const late=await page.request.get(tail.href);assert.equal(late.status(),200,await late.text());
    const tailIds=(await late.json()).items.map(row=>row.equipment.recordId);
    assert.ok(tailIds.includes(scale.target.recordId)&&tailIds.indexOf(scale.target.recordId)>=2);
    async function responseAfter(click,search,after=null){
      const [response]=await Promise.all([page.waitForResponse(r=>{
        const u=new URL(r.url());return u.pathname===site.pathname&&r.request().method()==='GET'&&u.searchParams.get('search')===search&&u.searchParams.get('afterId')===after;
      }),click()]);
      assert.equal(response.status(),200,await response.text());return response.json();
    }
    await responseAfter(()=>view.panel.getByRole('button',{name:'Equipment register',exact:true}).click(),'');
    const register=view.panel.getByRole('region',{name:'Equipment register',exact:true});
    const table=register.getByRole('table',{name:'Equipment register results',exact:true});
    assert.equal(await table.getByText(scale.serial,{exact:true}).count(),0);
    await responseAfter(()=>register.getByRole('button',{name:'Load more equipment',exact:true}).click(),'',scale.idAt(50));
    await register.getByRole('searchbox',{name:'Find equipment',exact:true}).fill(scale.serial);
    await responseAfter(()=>register.getByRole('button',{name:'Search equipment',exact:true}).click(),scale.serial);
    await table.getByText(scale.serial,{exact:true}).waitFor();
    await view.panel.getByRole('combobox',{name:'Inventory action',exact:true}).selectOption('request_equipment_booking');
    const form=view.panel.getByRole('form',{name:'Request an equipment booking entry',exact:true});
    const picker=form.getByRole('combobox',{name:'Equipment',exact:true});
    await form.getByRole('button',{name:'Load more choices for equipment',exact:true}).waitFor();
    assert.equal(await picker.locator('option').count(),51);
    const candidates=await responseAfter(()=>form.getByRole('button',{name:'Load more choices for equipment',exact:true}).click(),'',scale.idAt(50));
    assert.equal(candidates.items[0].equipment.recordId,scale.idAt(51));
    const query=form.getByRole('searchbox',{name:'Find equipment by tag or serial',exact:true});
    async function find(text){await query.fill(text);return responseAfter(()=>form.getByRole('button',{name:'Search equipment choices',exact:true}).click(),text);}
    const found=await find(scale.serial);assert.equal(found.items.length,1);assert.deepEqual(found.items[0].equipment,operationPin(scale.target));
    await picker.selectOption(scale.target.recordId);
    assert.match(await picker.locator('option:checked').innerText(),/Scale Fort Worth south.*yard.*ready/i);
    await find('Missing tool 888');assert.equal(await picker.inputValue(),'');assert.equal(await picker.locator('option').count(),1);
    await find(scale.tag.toLowerCase());
    const reserved=await submitOperation(view,'request_equipment_booking',{equipment:scale.target,plan:scale.planPin,start:'2026-10-20T13:00:00Z',end:'2026-10-20T15:00:00Z',sourceReference:'Foreman reserved target serial after 2,002 earlier inventory registrations.'});
    assert.deepEqual(reserved.data.equipment,operationPin(scale.target));assert.deepEqual(reserved.data.plan,scale.planPin);
    const other=await page.request.get(new URL(site.pathname.replace(scale.branchId,branchA2Id)+'?search='+encodeURIComponent(scale.serial),site).href);
    assert.ok([403,404].includes(other.status()));assert.ok(!(await other.text()).includes(scale.serial));
    const multi={...fixture,ctx:{...fixture.ctx,branchIds:[scale.branchId,branchA2Id]}};
    await withClaimReviewer(page,multi,async operator=>{
      const scoped=await enterInventoryOperations(operator,scale.branchId);
      const actions=scoped.panel.getByRole('combobox',{name:'Inventory action',exact:true});
      await actions.selectOption('request_equipment_booking');
      const q=scoped.panel.getByRole('searchbox',{name:'Find equipment by tag or serial',exact:true});
      const select=scoped.panel.getByRole('combobox',{name:'Equipment',exact:true});
      await q.fill(scale.serial);await scoped.panel.getByRole('button',{name:'Search equipment choices',exact:true}).click();
      await select.selectOption(scale.target.recordId);
      await operator.getByRole('combobox',{name:'Stock count branch',exact:true}).selectOption(branchA2Id);
      await operator.getByRole('button',{name:'Inventory operations',exact:true}).click();
      const second=site.pathname.replace(scale.branchId,branchA2Id);
      const [selection]=await Promise.all([operator.waitForResponse(r=>new URL(r.url()).pathname===second),actions.selectOption('request_equipment_booking')]);
      assert.equal(selection.status(),200);assert.equal((await selection.json()).items.length,0);
      assert.equal(await q.inputValue(),'');assert.equal(await select.inputValue(),'');
      assert.equal(await select.locator('option').count(),1);
    },'two-branch-equipment-planner',async()=>{});
    const limited={...fixture,ctx:{...fixture.ctx,grants:['jobs:read']}};
    await withClaimReviewer(page,limited,async viewer=>{
      const denied=await viewer.request.get(new URL(site.pathname+'?search='+encodeURIComponent(scale.serial),viewer.url()).href);
      assert.equal(denied.status(),403);assert.ok(!(await denied.text()).includes(scale.target.recordId));
    },'unassigned-equipment-reader',async()=>{});
    console.log('P8BU equipment search and booking: verified 2,002 earlier keys, literal serial search, independent 50-row cursors, filter reset, original edition and denied branch/role.');
    console.log('P8BU signed-in Chromium approved one lift booking and blocked the overlapping crew interval for the same serialized asset.');
  }finally{await source.close();}
}
