import {ApiError} from '../domain/errors.js';
export const fileConflict=(m:string):never=>{throw new ApiError('DEPRECIATION_FILE_CONFLICT',409,m);};
export const fileCorrupt=():never=>{throw new ApiError('DEPRECIATION_FILE_INTEGRITY',503,'The retained depreciation file could not be verified.');};
