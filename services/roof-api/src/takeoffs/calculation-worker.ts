import {parentPort,workerData} from 'node:worker_threads';
import {calculateTakeoff} from './calculation.js';
import {ApiError} from '../domain/errors.js';
try{parentPort!.postMessage({result:calculateTakeoff(workerData)});}catch(e){parentPort!.postMessage({error:e instanceof ApiError?e.code:'ENGINE_FAILURE',retryable:!(e instanceof ApiError)});}
