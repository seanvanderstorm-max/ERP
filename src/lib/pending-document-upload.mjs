export async function uploadDigest(file){
 const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
 return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
export function pendingUpload(scope){
 try{const raw=JSON.parse(sessionStorage.getItem(scope));return raw&&typeof raw.name==='string'&&Number.isSafeInteger(raw.size)&&raw.size>0&&/^[a-f0-9]{64}$/.test(raw.sha256)&&typeof raw.key==='string'?raw:null;}catch{return null;}
}
export function savePendingUpload(scope,record){
 try{if(record)sessionStorage.setItem(scope,JSON.stringify(record));else sessionStorage.removeItem(scope);}catch{/* The current view retains the request if browser storage is unavailable. */}
}