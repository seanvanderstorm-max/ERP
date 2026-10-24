import {ApiError} from '../domain/errors.js';
type V=Record<string,any>;
const fail=(s:string):never=>{throw new ApiError('INVALID_QUANTITY_BINDING',400,s);};
const S=1000000n;
function decimal(v:any,places=6,max=1000000000n*S){if(typeof v!=='string'||v.length>24||!new RegExp('^(0|[1-9]\\d*)(\\.\\d{1,'+places+'})?$').test(v))fail('Use bounded plain decimal quantities');const [a,b='']=v.split('.');const n=BigInt(a)*S+BigInt(b.padEnd(6,'0'));if(n>max)fail('Quantity is too large');return n;}
const text=(n:bigint)=>String(n/S)+(n%S?'.'+String(n%S).padStart(6,'0').replace(/0+$/,''):'');
export function convertTakeoffQuantity(canonicalUnit:string,value:string,target:string){
 const aliases:V={sqft:'sq_ft',sq_ft:'sq_ft',square:'squares',squares:'squares',ft:'ft',in:'in',count:'count',each:'each'},unit=aliases[target];
 const factors:V={sqft:{sq_ft:[1n,1n],squares:[1n,100n]},ft:{ft:[1n,1n],in:[12n,1n]},count:{count:[1n,1n],each:[1n,1n]}};
 const factor=factors[canonicalUnit]?.[unit];if(!factor)fail('Takeoff and estimate units are incompatible');const n=decimal(value),[num,den]=factor as [bigint,bigint],converted=(n*num+den/2n)/den;
 if(converted<=0n||converted>1000000n*S)fail('Converted estimate quantity is zero at six decimals or exceeds one million');if(['count','each'].includes(unit)&&converted%S!==0n)fail('Count/each quantities must be whole numbers');return {unit,quantity:text(converted)};
}
export function bindingValues(quantity:V,selection:any,targetUnit:any,wastePercent:any){
 if(!['base','with_waste'].includes(selection))fail('Explicit base or waste-inclusive quantity choice required');const waste=decimal(wastePercent,2,100n*S);if(selection==='with_waste'&&waste!==0n)fail('Waste-inclusive quantities require zero estimating waste');
 return {...convertTakeoffQuantity(quantity.canonicalUnit,selection==='base'?quantity.baseQuantity:quantity.quantityWithWaste,targetUnit),wastePercent:text(waste)};
}
export function validateBoundLine(line:V){const b=line.takeoffBinding;if(!b||b.schema!=='takeoff-binding-v1'||b.fieldVerified!==false||line.quantityBasis!=='takeoff_reviewed'||line.measurementIndex!==null)fail('Reviewed takeoff provenance must remain distinct from field verification');const v=bindingValues(b.quantity,b.selection,b.targetUnit,b.wastePercent);if(v.unit!==line.unit||v.quantity!==line.quantity||v.wastePercent!==line.wastePercent)fail('Bound quantity, unit or waste was altered; explicitly rebind or detach first');}
