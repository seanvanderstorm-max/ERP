import {ApiError} from '../domain/errors.js';
export const caseConflict=(message:string):never=>{throw new ApiError('MORTGAGE_CASE_CONFLICT',409,message);};
export const caseCorrupt=():never=>{throw new ApiError('MORTGAGE_CASE_INTEGRITY',503,'The retained mortgage collection case could not be verified.');};
