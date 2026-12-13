// Convert decimal input to integer cents without using floating-point arithmetic.
export function dollarsToCents(input){
  if(typeof input!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(input))throw Error('Enter a nonnegative amount with up to two decimal places.');
  const [whole,fraction='']=input.split('.');
  return (whole+fraction.padEnd(2,'0')).replace(/^0+(?=\d)/,'');
}
export function centsToDollars(value){
  if(typeof value!=='string'||!/^(?:0|[1-9]\d*)$/.test(value))throw Error('The recorded amount could not be verified.');
  const padded=value.padStart(3,'0');
  return padded.slice(0,-2)+'.'+padded.slice(-2);
}
export function signedDollarsToCents(input){
  if(typeof input!=='string'||!/^[-]?\d+(?:\.\d{1,2})?$/.test(input))throw Error('Enter a signed amount with up to two decimal places.');
  const value=dollarsToCents(input.replace(/^-/,''));
  return input.startsWith('-')&&value!=='0'?'-'+value:value;
}
