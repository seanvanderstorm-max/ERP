import {calculate} from '../src/calculations.mjs';

// Synthetic composition example with deliberately invented rates.
// This does not import a Roof Wizard job or reproduce its entire estimate engine.
const geometry=calculate('measure-planar-loops',{loops:[
  [[0,0],[10000,0],[10000,10000],[0,10000]],
  [[1000,1000],[3000,1000],[3000,3000],[1000,3000]]
]});
const area=calculate('convert-measurement',{value:geometry.result.area,dimension:'area',system:'metric'});
const areaQuantityMilli=Math.round(area.result.value*1000);
const edgePieces=calculate('split-pieces',{mode:0,runLength:10000,stockLength:6000,allowance:150});
const rate=calculate('rate-band',{quantity:area.result.value,thresholds:[100,200],rates:[3.5,3]});
const labour=calculate('accumulate-labour-line',{rows:[],description:'Synthetic area labour',quantity:area.result.value,
  alternateQuantity:area.result.value,rate:rate.result.rate,mode:0,skipMarker:'',nonMergeDescription:'Synthetic exclusion'});
const materialLines=calculate('quote-lines',{lines:[
  {unitPriceCents:280,quantityMilli:areaQuantityMilli},
  {unitPriceCents:1500,quantityMilli:edgePieces.result.count*1000}
]});
const labourLines=calculate('quote-lines',{lines:[{unitPriceCents:Math.round(rate.result.rate*100),quantityMilli:areaQuantityMilli}]});
const summary=calculate('quote-summary',{materialSubtotalCents:materialLines.result.subtotalCents,
  labourSubtotalCents:labourLines.result.subtotalCents,materialMarkupBasisPoints:1500,
  labourMarkupBasisPoints:1000,taxBasisPoints:1000});
console.log(JSON.stringify({case:'Synthetic planar example; invented prices and new orchestration policy',
  inputUnits:'millimetres',nativeJobImported:false,runtimeParityVerified:false,
  geometry,area,edgePieces,rate,labour,materialLines,labourLines,summary},null,2));
