import {createRecord} from '../../src/commands/receipt.js';
import {warehouseFrom} from './warehouse.js';
export async function intakeCandidates(db:Parameters<typeof warehouseFrom>[0]){
 const f=await warehouseFrom(db);try{
 const add=(kind:'customers'|'properties',key:string,payload:any)=>createRecord(db.pool,f.admin,{kind,key,payload});
 const a=(await add('customers','case-a',{displayName:'Smith Roofing Group'})).result.record,b=(await add('customers','case-b',{displayName:'Smith Roofing Group North'})).result.record;
 const one=(await add('properties','address-a',{customerId:a.id,addressLine1:'101 Cypress Street',city:'Dallas',stateCode:'TX',postalCode:'75001'})).result.record;
 const two=(await add('properties','address-b',{customerId:b.id,addressLine1:'101 Cypress St',city:'Austin',stateCode:'TX',postalCode:'78701'})).result.record;
 return {...f,a,b,one,two};
 }catch(e){await f.close();throw e;}
}