import {enteredMeasurement,validStoredMeasurement} from './claim-measurement-units.mjs';

export function enteredWasteBasis(row,label){
  const text=row.wasteBasis??'',basis=text.trim();
  if(text.length>200||/[\x00-\x1f\x7f]/.test(text))throw Error(label+' needs a waste basis of up to 200 characters on a single line.');
  return {...enteredMeasurement(row,label+' measured quantity','measuredQuantity','measuredUnit'),
    ...enteredMeasurement(row,label+' purchase quantity','purchaseQuantity','purchaseUnit'),...(basis?{wasteBasis:basis}:{})};
}

export function validStoredWasteBasis(row){
  return validStoredMeasurement(row,'measuredQuantity','measuredUnit')&&validStoredMeasurement(row,'purchaseQuantity','purchaseUnit')&&
    (row.wasteBasis===undefined||(typeof row.wasteBasis==='string'&&row.wasteBasis.length>0&&row.wasteBasis.length<=200&&
    row.wasteBasis===row.wasteBasis.trim()&&!/[\x00-\x1f\x7f]/.test(row.wasteBasis)));
}
