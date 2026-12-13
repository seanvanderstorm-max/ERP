import {purchasingCommand} from '../../dist/src/purchasing/service.js';
import {operationPin} from './inventory-operation-driver.mjs';
export async function rentalSupplier(source,branch){
  const saved=await purchasingCommand(source.db.pool,source.admin,'vendor','create',{branchId:branch,vendor:{
    name:'Synthetic North Texas Lift Rental',contact:'Rental dispatcher',email:'',phone:'',address:'Fort Worth',terms:'Signed hire',state:'active'}},'rental-supplier-qa');
  const vendor=saved.result.record;return {id:vendor.id,revision:vendor.revision};
}
export function rentalTerms(equipment,supplier){
  return {equipment:operationPin(equipment),supplier,onHire:'2026-01-05',expectedOffHire:'2026-01-08',calendar:'weekdays',minimumDays:2,dailyCents:'10000',agreement:'Signed synthetic rental contract RNT-23.'};
}
