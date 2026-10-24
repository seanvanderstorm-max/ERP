/** Dollars typed by a person become exact cents text. Anything that is not plain dollars-and-cents is refused, never rounded. */
export const toCents=(text,{signed=false}={})=>{const m=(signed?/^(-?)(\d{1,13})(?:\.(\d{1,2}))?$/:/^()(\d{1,13})(?:\.(\d{1,2}))?$/).exec(String(text).trim());if(!m)return null;const v=BigInt(m[2])*100n+BigInt((m[3]??'').padEnd(2,'0')||'0');return v===0n&&!signed?null:((m[1]==='-'&&v!==0n?'-':'')+v.toString());};
export const dollars=c=>{const n=BigInt(c??0),a=n<0n?-n:n;return (n<0n?'-':'')+(a/100n)+'.'+(a%100n).toString().padStart(2,'0');};
