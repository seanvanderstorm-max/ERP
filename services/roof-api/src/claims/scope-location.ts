import {ApiError} from '../domain/errors.js';

const sourceCodePattern=/^[A-Z0-9][A-Z0-9._-]{0,39}$/;
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
function normalizedLocation(location:string){return location.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();}
export function locationField(line:Record<string,unknown>):{roofLocation?:string}{
  if(!Object.hasOwn(line,'roofLocation'))return {};
  const value=line.roofLocation;
  if(typeof value!=='string'||!value.trim()||value.trim().length>80||/\p{Cc}|\p{Cs}/u.test(value)||
    Buffer.byteLength(normalizedLocation(value),'utf8')>320)return invalid('Use a roof section or elevation of up to 80 characters without control characters.');
  return {roofLocation:value.trim()};
}
export function scopeLineKey(line:{code:string;roofLocation?:string}){
  return line.roofLocation?line.code+'@'+Buffer.from(normalizedLocation(line.roofLocation),'utf8').toString('hex'):line.code;
}
export function validWorksheetKey(value:unknown):value is string{
  if(typeof value!=='string')return false;
  const [code,position,...rest]=value.split('@');
  return !!code&&sourceCodePattern.test(code)&&!rest.length&&(position===undefined||/^(?:[a-f0-9]{2}){1,320}$/.test(position));
}
export function checkSourceLocations(lines:ReadonlyArray<{code:string;roofLocation?:string}>){
  const seen=new Set<string>(),allCodes=new Set<string>();
  for(const line of lines){
    const key=scopeLineKey(line);
    if(!sourceCodePattern.test(line.code))return invalid('Use a line code beginning with a letter or number.');
    if(seen.has(key)||seen.has(line.code)||!line.roofLocation&&allCodes.has(line.code))
      return invalid('Repeated line codes require a different named roof location on each occurrence.');
    allCodes.add(line.code);seen.add(key);
  }
}
