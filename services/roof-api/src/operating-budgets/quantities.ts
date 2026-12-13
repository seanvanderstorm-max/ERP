import {bad} from './model.js';
/** Keep fractional roofing quantities exact to a thousandth of a unit. */
export function quantity(value:unknown):string{
  if(typeof value!=='string'&&!(typeof value==='number'&&Number.isSafeInteger(value)))return bad('Enter units as a decimal with up to three fractional places.');
  const raw=String(value);
  if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(raw))return bad('Enter a nonnegative quantity with up to three fractional places.');
  const [whole='0',fraction='']=raw.split('.');
  const trimmed=fraction.replace(/0+$/,'');
  if(BigInt(whole)>1000000n||BigInt(whole)===1000000n&&trimmed)return bad('Enter at most one million units per month.');
  return whole+(trimmed?'.'+trimmed:'');
}
export function extendUnits(units:string|number,rateCents:string,multiplierBps=10000):string{
  const [whole='0',fraction='']=quantity(units).split('.');
  const thousandths=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  return String((thousandths*BigInt(rateCents)*BigInt(multiplierBps)+5000000n)/10000000n);
}
