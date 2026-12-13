import {createHash} from 'node:crypto';
import {createConnection} from 'node:net';
import {performance} from 'node:perf_hooks';
import {scanClamavSocket} from './clamav.js';
import {MAX_DOCUMENT_BYTES,type DocumentScanner} from './service.js';

type Verdict='clean'|'rejected'|'quarantined';
type Options={port:number;maxSignatureAgeHours:number;timeoutMs?:number};
const MAX_RESPONSE=512, MAX_ACTIVE=4;
// Built in pieces so the harmless test signature is not present as a whole in source or artifacts.
const eicar=()=>Buffer.from(['X5O!P%@AP[4',String.fromCharCode(92),'PZX54(P^)7CC)7}$','EICAR','-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join(''),'ascii');
const cleanControl=()=>Buffer.from('RoofUs harmless scanner control\n','ascii');

// ClamD's VERSION record is timezone-less. This parser is valid only where the
// operator has configured and independently verified that the daemon runs UTC.
export function parseClamavVersion(frame:Buffer,nowMs:number,maxAgeMs:number):string|null{
 if(!Buffer.isBuffer(frame)||frame.length>MAX_RESPONSE||!Number.isFinite(nowMs)||!Number.isFinite(maxAgeMs)||maxAgeMs<=0)return null;
 const match=/^ClamAV ([0-9]+\.[0-9]+\.[0-9]+(?:[-.][A-Za-z0-9._-]+)?)\/([1-9][0-9]*)\/(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ( [1-9]|[12][0-9]|3[01]) ([0-2][0-9]):([0-5][0-9]):([0-5][0-9]) (20[2-9][0-9]|2100)\n?\x00$/.exec(frame.toString('latin1'));
 if(!match)return null;
 const [,engine,db,weekday,month,day,hh,mm,ss,yyyy]=match;
 const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 const y=Number(yyyy),mo=months.indexOf(month!),d=Number(day),h=Number(hh),m=Number(mm),sec=Number(ss);
 if(h>23)return null;
 const stamp=Date.UTC(y,mo,d,h,m,sec),date=new Date(stamp);
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==mo||date.getUTCDate()!==d||weekdays[date.getUTCDay()]!==weekday||stamp>nowMs||nowMs-stamp>maxAgeMs)return null;
 // Match actual engine/database/date across the scan, ignoring only optional newline.
 return `${engine}/${db}/${stamp}`;
}

function versionFrame(port:number,timeout:number):Promise<Buffer|null>{
 return new Promise(resolve=>{
  let settled=false,sent=false,reply=Buffer.alloc(0);const socket=createConnection({host:'127.0.0.1',port});
  const finish=(value:Buffer|null)=>{if(settled)return;settled=true;clearTimeout(timer);socket.destroy();resolve(value);};
  const timer=setTimeout(()=>finish(null),timeout);
  socket.on('error',()=>finish(null));
  socket.on('connect',()=>socket.write(Buffer.from('zVERSION\0','ascii'),error=>{if(error)finish(null);else sent=true;}));
  socket.on('data',(chunk:Buffer)=>{if(!sent||reply.length+chunk.length>MAX_RESPONSE){finish(null);return;}reply=Buffer.concat([reply,chunk]);});
  socket.on('end',()=>finish(sent?reply:null));socket.on('close',()=>finish(null));
 });
}

/** Runtime guard around a trusted, independently qualified loopback clamd. */
export function createQualifiedClamavScanner(options:Options):DocumentScanner{
 if(!options||Object.keys(options).some(k=>!['port','maxSignatureAgeHours','timeoutMs'].includes(k))||!Number.isInteger(options.port)||options.port<1||options.port>65535||!Number.isInteger(options.maxSignatureAgeHours)||options.maxSignatureAgeHours<1||options.maxSignatureAgeHours>48)throw Error('Explicit scanner port and signature-age policy required');
 const timeout=options.timeoutMs??4000;if(!Number.isInteger(timeout)||timeout<100||timeout>4500)throw Error('Scanner total timeout must be 100–4500 ms');
 const maxAge=options.maxSignatureAgeHours*3600000,port=options.port;let active=0,qualificationIdentity:string|null=null;
 return {name:'clamav-instream',get qualificationIdentity(){return qualificationIdentity;},async scan(bytes:Buffer,_mediaType:string):Promise<Verdict>{
  if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX_DOCUMENT_BYTES||active>=MAX_ACTIVE)return 'quarantined';
  const content=Buffer.from(bytes);active++;const startMono=performance.now(),startWall=Date.now(),deadline=startMono+timeout;
  const remaining=()=>{const mono=performance.now(),wall=Date.now();if(!Number.isFinite(wall)||Math.abs((wall-startWall)-(mono-startMono))>1000)return 0;return Math.max(0,Math.floor(deadline-mono));};
  const readVersion=async()=>{const ms=remaining();if(ms<1)return null;const frame=await versionFrame(port,ms);return frame&&remaining()>0?parseClamavVersion(frame,Date.now(),maxAge):null;};
  const scan=async(data:Buffer,expectedEicar=false):Promise<Verdict>=>{const ms=remaining();if(ms<1)return 'quarantined';return scanClamavSocket(createConnection({host:'127.0.0.1',port}),data,ms,expectedEicar);};
  try{
   const first=await readVersion();if(!first||await scan(cleanControl())!=='clean'||await scan(eicar(),true)!=='rejected')return 'quarantined';
   const result=await scan(content);if(result==='quarantined')return result;
   const last=await readVersion();if(remaining()<=0||last!==first)return 'quarantined';
   qualificationIdentity=createHash('sha256').update(JSON.stringify({adapter:'clamav-instream',port,maxSignatureAgeHours:options.maxSignatureAgeHours,
    timeoutMs:timeout,engineAndSignatureDatabase:last})).digest('hex');
   return result;
  }catch{return 'quarantined';}finally{active--;}
 }};
}
