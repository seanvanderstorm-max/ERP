import type {Pool} from 'pg';
import {warehouseFrom} from './warehouse.js';
import {branchAId} from './principals.js';
import {purchasingCommand} from '../../src/purchasing/service.js';
export async function startupVendors(db:Parameters<typeof warehouseFrom>[0]){
 const f=await warehouseFrom(db);try{
 const add=async(name:string,address:string,key:string)=>(await purchasingCommand(db.pool,f.admin,'vendor','create',{branchId:branchAId,vendor:{name,address,state:'active',email:'',phone:'',terms:'Net 30',contact:''}},key)).result.record;
 const a=await add('Tarrant Roofing Supply LLC','100 Main St','start-supplier-a'),b=await add('Tarrant Roofing Supply Inc','200 Main St','start-supplier-b');
 return {...f,a,b};}catch(e){await f.close();throw e;}
}