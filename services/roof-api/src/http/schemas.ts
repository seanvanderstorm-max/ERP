import {recordDefinitions,type RecordKind} from '../domain/records.js';
import {uuidPattern} from '../auth/context.js';
const id={type:'string',pattern:uuidPattern.source};
const lengths:Record<string,number>={displayName:200,name:200,number:64,addressLine1:250,city:120,stateCode:2,postalCode:20};
export const idParams={type:'object',additionalProperties:false,required:['id'],properties:{id}};
export const listQuery={type:'object',additionalProperties:false,properties:{limit:{type:'string',pattern:'^[1-9][0-9]{0,2}$'},afterId:id}};
export function bodySchema(kind:RecordKind,update=false){
  const fields=Object.keys(recordDefinitions[kind].fields);
  const properties=Object.fromEntries(fields.map(key=>[key,key.endsWith('Id')?id:{type:'string',minLength:1,maxLength:lengths[key]??20}]));
  return {type:'object',additionalProperties:false,minProperties:1,properties,...(update?{}:{required:fields.filter(f=>f!=='state')})};
}
