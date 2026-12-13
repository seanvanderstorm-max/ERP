export const reviewReasonLabels={source_only:'One source only',amount:'Amount',quantity:'Quantity',unit_rate:'Unit rate',
  measured_quantity:'Measured quantity',purchase_quantity:'Purchase quantity',waste_basis:'Waste basis',inclusion:'Scope inclusion',
  tax:'Tax',depreciation:'Depreciation',cash_value:'Stated cash values'};
const pairs=[
  ['amount',['amountCents']],['quantity',['quantity','unit']],['unit_rate',['unitRateUsd','rateUnit']],
  ['measured_quantity',['measuredQuantity','measuredUnit']],['purchase_quantity',['purchaseQuantity','purchaseUnit']],
  ['waste_basis',['wasteBasis']],['inclusion',['scopeStatus','scopeReason']],['tax',['taxCents','taxBasisCents','taxBasis']],
  ['depreciation',['recoverableDepreciationCents','nonrecoverableDepreciationCents']],['cash_value',['rcvCents','statedAcvCents']]
];
const normalized=value=>typeof value==='string'?value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase():value;
export function scopeReviewReasons(row){
  if(!row.carrier||!row.contractor)return row.differenceCents==='0'?['source_only']:['source_only','amount'];
  return pairs.filter(([,fields])=>fields.some(key=>normalized(row.carrier[key])!==normalized(row.contractor[key]))).map(([reason])=>reason);
}
export function validReviewReasons(row,required=false){
  if(row.reviewReasons===undefined)return !required;
  const expected=scopeReviewReasons(row);
  return Array.isArray(row.reviewReasons)&&row.reviewReasons.length===expected.length&&row.reviewReasons.every((value,i)=>value===expected[i]);
}
export function sameReviewFacts(left,right){
  return pairs.every(([,fields])=>fields.every(key=>left[key]===right[key]));
}
export function displayReviewReasons(row){
  const reasons=row.reviewReasons??scopeReviewReasons(row);
  return reasons.map(k=>reviewReasonLabels[k]).join(', ')||'No differences';
}
