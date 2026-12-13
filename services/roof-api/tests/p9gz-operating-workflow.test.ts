import test from 'node:test';
import assert from 'node:assert/strict';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {workspaceSearch,workspaceSearchOpen} from '../src/search/service.js';
test('P9GZ property address search respects current access on both list and open',async()=>{
 const f=await serviceTicketFixture();try{
 const r=await workspaceSearch(f.db.pool,f.reader,{kind:'properties',query:f.property.addressLine1});assert.equal(r.items[0].id,f.property.id);
 const opened=await workspaceSearchOpen(f.db.pool,f.reader,'properties',f.property.id);assert.equal(opened.addressLine1,f.property.addressLine1);
 await assert.rejects(workspaceSearchOpen(f.db.pool,{...f.reader,grants:['jobs:read']},'properties',f.property.id),{status:403});
 }finally{await f.close();}
});