export async function handoffByteHash(bytes){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
}
export function canonicalReportJson(report){
  return JSON.stringify(report,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
export async function handoffReportHash(report){
  return handoffByteHash(new TextEncoder().encode(canonicalReportJson(report)));
}
