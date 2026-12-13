import {createConnection,type Socket} from 'node:net';
import {MAX_DOCUMENT_BYTES,type DocumentScanner} from './service.js';

type Verdict='clean'|'rejected'|'quarantined';
type Options={port:number;timeoutMs?:number};
const MAX_REPLY_BYTES=512;
const MAX_ACTIVE_SCANS=4;

// Internal protocol seam; the factory below always creates a loopback socket.
// A successful write callback means the OS accepted the bytes; it does not
// prove a daemon actually read or scanned them. Daemon qualification is vital.
export function scanClamavSocket(socket:Socket,bytes:Buffer,timeout:number,expectedEicar=false):Promise<Verdict>{
 return new Promise<Verdict>(resolve=>{
  let settled=false,sent=false,reply=Buffer.alloc(0);
  const finish=(verdict:Verdict)=>{if(settled)return;settled=true;clearTimeout(timer);socket.destroy();resolve(verdict);};
  const timer=setTimeout(()=>finish('quarantined'),timeout);
  socket.on('error',()=>finish('quarantined'));
  socket.on('connect',()=>{
   const length=Buffer.alloc(4);length.writeUInt32BE(bytes.length);
   socket.write(Buffer.from('zINSTREAM\0','ascii'));
   socket.write(length);socket.write(bytes);socket.write(Buffer.alloc(4),error=>{if(error)finish('quarantined');else sent=true;});
  });
  socket.on('data',(chunk:Buffer)=>{
   if(!sent){finish('quarantined');return;}
   if(reply.length+chunk.length>MAX_REPLY_BYTES){finish('quarantined');return;}
   reply=Buffer.concat([reply,chunk]);
  });
  socket.on('end',()=>{
   if(!sent){finish('quarantined');return;}
   // Read to EOF so extra records cannot follow an apparent clean response.
   if(reply.equals(Buffer.from('stream: OK\0','ascii'))){finish('clean');return;}
   const raw=reply.toString('latin1');
   if(/^stream: [\x20-\x7e]{1,400} FOUND\x00$/.test(raw)&&(!expectedEicar||/^stream: (?:Eicar-Signature|Win\.Test\.EICAR_HDB-1) FOUND\x00$/i.test(raw))){finish('rejected');return;}
   finish('quarantined');
  });
  socket.on('close',()=>finish('quarantined'));
 });
}

/** Protocol-only test seam. Production startup must use the guarded wrapper; this factory does not check signature age or controls. TCP has no TLS or authentication. */
export function createClamavScanner(options:Options):DocumentScanner{
 if(!options||!Number.isInteger(options.port)||options.port<1||options.port>65535||Object.keys(options).some(k=>!['port','timeoutMs'].includes(k)))throw Error('A valid local scanner port is required');
 const timeout=options.timeoutMs??4000;
 if(!Number.isInteger(timeout)||timeout<25||timeout>4500)throw Error('Scanner timeout must be 25–4500 ms');
 let active=0;
 return {
  name:'clamav-instream',
  async scan(bytes:Buffer,_mediaType:string):Promise<Verdict>{
   if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX_DOCUMENT_BYTES||active>=MAX_ACTIVE_SCANS)return 'quarantined';
   active++;
   try{return await scanClamavSocket(createConnection({host:'127.0.0.1',port:options.port}),bytes,timeout);}
   catch{return 'quarantined';}finally{active--;}
  },
 };
}
