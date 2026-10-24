import {Pool} from 'pg';
import {databaseEnvironment} from '../../src/config.js';
import {resolveProcessingWorker,claimProcessingTask} from '../../src/takeoffs/processing.js';
const cfg=databaseEnvironment();if(cfg.testName!=='roof_phase2a_test')throw Error('Isolated crash fixture only');
const pool=new Pool({connectionString:cfg.databaseUrl}),ctx=await resolveProcessingWorker(pool,process.argv[2]!);const claimed=await claimProcessingTask(pool,ctx,process.argv[3]!,1000);if(!claimed.lease)throw Error('Crash fixture must claim an actual task');process.stdout.write('LEASE_COMMITTED\n');process.exit(17);
