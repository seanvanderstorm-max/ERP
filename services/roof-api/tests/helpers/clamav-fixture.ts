import {createServer,type Socket} from 'node:net';
import {once} from 'node:events';
export type FakeClamdAction=(socket:Socket,index:number)=>void;
export async function fakeClamd(action:FakeClamdAction){
 const frames:Buffer[]=[],sockets=new Set<Socket>();
 const server=createServer(socket=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});
  let bytes=Buffer.alloc(0),done=false;
  socket.on('data',(chunk:Buffer)=>{
   if(done)return;bytes=Buffer.concat([bytes,chunk]);if(bytes.length<14)return;
   const length=bytes.readUInt32BE(10),total=10+4+length+4;if(bytes.length<total)return;
   done=true;frames.push(bytes);action(socket,frames.length-1);
  });
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();if(!address||typeof address==='string')throw Error('Expected TCP socket');
 return {port:address.port,frames,close:async()=>{for(const s of sockets)s.destroy();await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}};
}
export const reply=(message:string):FakeClamdAction=>socket=>socket.end(Buffer.from(message,'ascii'));
