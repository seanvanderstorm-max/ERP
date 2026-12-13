export function dollarsToCents(input){
  const text=String(input??'').trim();
  if(!/^(0|[1-9]\d{0,14})(\.\d{1,2})?$/.test(text))throw Error('Enter a nonnegative US dollar amount with up to two decimal places.');
  const [whole,fraction='']=text.split('.');
  return String(BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0')));
}
export function showCents(value){
  if(!/^-?\d+$/.test(String(value)))return String(value);
  const amount=BigInt(value),whole=amount<0n?-amount:amount;
  return (amount<0n?'−':'')+'$'+(whole/100n).toLocaleString('en-US')+'.'+String(whole%100n).padStart(2,'0');
}
