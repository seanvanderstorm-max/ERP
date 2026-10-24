export class ApiError extends Error {
  constructor(public readonly code: string, public readonly status: number, message: string) { super(message); }
}
export function safeDatabaseError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const code=(error as {code?:string})?.code;
  if(code==='23505')return new ApiError('DUPLICATE_RECORD',409,'Record conflicts with an existing record');
  if(code==='23503'||code==='23514')return new ApiError('INVALID_RELATIONSHIP',422,'Invalid or unavailable relationship');
  if(code==='42501')return new ApiError('FORBIDDEN',403,'Permission denied');
  if(code==='22P02')return new ApiError('INVALID_REQUEST',400,'Invalid request');
  return new ApiError('SERVICE_UNAVAILABLE',503,'Service temporarily unavailable');
}
