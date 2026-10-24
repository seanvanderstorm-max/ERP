import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {runtimeEnvironment} from './config.js';
import type {Authenticator} from './auth/context.js';
import {createApp} from './http/app.js';
import {createIdentityService,identityEnvironment} from './auth/identity.js';
import {registerWeb} from './http/web.js';
export async function startServer(authenticate?:Authenticator){
  // Resolve identity configuration before opening the pool; there is no fallback login.
  const identityConfig=authenticate?undefined:{...identityEnvironment(),afterLogin:process.env.ROOF_WEB_ROOT?'/workspace' as const:'/auth/session' as const};
  const config=runtimeEnvironment(),pool=new Pool({connectionString:config.databaseUrl});
  let app;
  try{app=createApp({pool,...(authenticate?{authenticate}:{identity:await createIdentityService(pool,identityConfig!)})});}
  catch(e){await pool.end();throw e;}
  if(process.env.ROOF_WEB_ROOT)try{await registerWeb(app,process.env.ROOF_WEB_ROOT);}catch(e){await app.close();await pool.end();throw e;}
  const port=Number(process.env.ROOF_API_PORT??8787);
  if(!Number.isInteger(port)||port<1||port>65535){await pool.end();throw Error('ROOF_API_PORT must be 1–65535');}
  app.addHook('onClose',async()=>{await pool.end();});
  try{await app.listen({host:'127.0.0.1',port});}catch(e){await app.close();throw e;}
  const shutdown=()=>{void app.close();};
  process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
  return app;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{await startServer();}catch{console.error('API startup refused: a real authenticator and valid database configuration are required.');process.exitCode=1;}
}
