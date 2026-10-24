import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {resolveProcessingWorker,startProcessingWorker} from '../src/takeoffs/processing.js';
const id=process.env.ROOF_TAKEOFF_WORKER_MEMBER_ID;if(!id)throw Error('Explicit ROOF_TAKEOFF_WORKER_MEMBER_ID assignment required');
const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
try{await resolveProcessingWorker(pool,id);const worker=startProcessingWorker(pool,id,{onError:code=>console.error('Takeoff worker: '+code)});console.log('Scoped takeoff calculation worker started; no external extraction adapter.');await new Promise(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve);});await worker.stop();}finally{await pool.end();}
