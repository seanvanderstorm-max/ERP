const database='roofus-field-scans-v1';
export function scanScope(ctx,branch){return JSON.stringify([ctx.tenantId,ctx.entityId,ctx.subject,branch]);}
export async function scanStore(mode,work){
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open(database,1);
    request.onupgradeneeded=()=>{
      const pending=request.result.createObjectStore('pending',{keyPath:['scope','scanId']});
      pending.createIndex('scope','scope');
      request.result.createObjectStore('device');
    };
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(['pending','device'],mode);
      let value;
      tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(tx.error??Error('Local scan storage was interrupted.'));
      try{work(tx.objectStore('pending'),tx.objectStore('device'),v=>{value=v;});}catch(e){tx.abort();reject(e);}
    });
  }finally{db.close();}
}
export function saveFieldScan(scope,fields){
  return scanStore('readwrite',(pending,devices,result)=>{
    const request=devices.get('device');
    request.onsuccess=()=>{
      const deviceId=request.result??crypto.randomUUID();if(!request.result)devices.add(deviceId,'device');
      const scanId=crypto.randomUUID(),scannedAt=new Date().toISOString();
      const row={scope,scanId,key:crypto.randomUUID(),scannedAt,body:{action:'replay_field_scan',data:{...fields,deviceId,scanId,scannedAt}}};
      pending.add(row);result(row);
    };
  });
}
export function listFieldScans(scope){
  return scanStore('readonly',(pending,devices,result)=>{
    const q=pending.index('scope').getAll(scope);
    q.onsuccess=()=>result(q.result.sort((a,b)=>a.scannedAt.localeCompare(b.scannedAt)));
  });
}
export function acknowledgeScan(scope,scanId){
  return scanStore('readwrite',(pending)=>pending.delete([scope,scanId]));
}
