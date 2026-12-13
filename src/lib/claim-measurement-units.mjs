export const estimateUnits=[
  ['SQ','Roofing squares'],['SF','Square feet'],['LF','Linear feet'],['EA','Each'],
  ['HR','Hours'],['DAY','Days'],['LB','Pounds'],['GAL','Gallons'],
  ['ROLL','Rolls'],['BDL','Bundles'],['BOX','Boxes'],['SET','Sets']
];

export function enteredMeasurement(row,label,quantityKey='quantity',unitKey='unit'){
  const quantity=(row[quantityKey]??'').trim(),unit=row[unitKey]??'';
  if(!quantity&&!unit)return {};
  if(!estimateUnits.some(([code])=>code===unit)||!quantity)throw Error(label+' needs both a quantity and its unit.');
  if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(quantity)||!/[1-9]/.test(quantity))
    throw Error(label+' needs a positive quantity up to 999999999.999 with at most three decimal places.');
  const [whole,fraction='']=quantity.split('.');
  const significant=fraction.replace(/0+$/,'');
  return {[quantityKey]:significant?whole+'.'+significant:whole,[unitKey]:unit};
}

export function validStoredMeasurement(row,quantityKey='quantity',unitKey='unit'){
  if(row[quantityKey]===undefined&&row[unitKey]===undefined)return true;
  if(typeof row[quantityKey]!=='string'||typeof row[unitKey]!=='string')return false;
  try{return enteredMeasurement(row,'Line',quantityKey,unitKey)[quantityKey]===row[quantityKey];}catch{return false;}
}
