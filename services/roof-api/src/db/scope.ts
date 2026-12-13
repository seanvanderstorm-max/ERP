import type {Pool,PoolClient} from 'pg';
import {assertContext,type RequestContext} from '../auth/context.js';
export async function withScope<T>(pool:Pool,context:RequestContext,fn:(client:PoolClient)=>Promise<T>,snapshot:boolean|'repeatable-read'=false):Promise<T>{
  assertContext(context);
  const client=await pool.connect();let broken:Error|undefined;
  try{
    await client.query(snapshot==='repeatable-read'?'BEGIN ISOLATION LEVEL REPEATABLE READ':snapshot?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');
    await client.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[context.tenantId,context.entityId]);
    const result=await fn(client);
    await client.query('COMMIT');return result;
  }catch(error){
    try{await client.query('ROLLBACK');}catch(e){broken=e instanceof Error?e:new Error('Rollback failed');}
    throw error;
  }finally{client.release(broken);}
}
