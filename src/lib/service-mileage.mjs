const milesLabels={startTenths:'Starting odometer (miles)',endTenths:'Ending odometer (miles)',allocatedTenths:'Miles allocated to this ticket'};
export const mileageLabel=field=>milesLabels[field.key]??field.label;
export const isMileageField=key=>Object.hasOwn(milesLabels,key);
export function displayMiles(tenths){
  if(!Number.isSafeInteger(tenths)||tenths<0)throw Error('Invalid recorded mileage.');
  return String(Math.floor(tenths/10))+'.'+String(tenths%10);
}
export function ticketEntryInputs(values){
  return Object.fromEntries(Object.entries(values).map(([key,v])=>[key,isMileageField(key)?displayMiles(v):v]));
}
export function ticketEntryUnits(values){
  return Object.fromEntries(Object.entries(values).map(([key,value])=>{
    if(!isMileageField(key)||value==='')return [key,value];
    const match=/^(\d+)(?:\.(\d))?$/.exec(String(value).trim());
    if(!match)throw Error('Enter mileage to the nearest tenth of a mile.');
    const n=BigInt(match[1])*10n+BigInt(match[2]??'0');
    if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('The odometer reading is too large.');
    return [key,Number(n)];
  }));
}
