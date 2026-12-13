const encode=new TextEncoder();
const codePattern=/^[A-Z0-9][A-Z0-9._-]{0,39}$/;
const normalize=value=>value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();

export function enteredRoofLocation(row,label){
  const raw=row.roofLocation??'';
  if(typeof raw!=='string'||/[\x00-\x1f\x7f]/.test(raw))throw Error(label+' needs a single-line roof location.');
  const roofLocation=raw.trim();
  if(!roofLocation)return {};
  const normalized=normalize(roofLocation);
  if(roofLocation.length>80||!normalized||encode.encode(normalized).length>320)throw Error(label+' roof location exceeds the allowed length.');
  return {roofLocation};
}
export function validStoredRoofLocation(line){
  if(line.roofLocation===undefined)return true;
  if(typeof line.roofLocation!=='string')return false;
  try{return enteredRoofLocation(line,'Line').roofLocation===line.roofLocation;}catch{return false;}
}
export function scopeLineKey(code,roofLocation){
  if(!roofLocation)return code;
  return code+'@'+Array.from(encode.encode(normalize(roofLocation)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export function validRowLocation(row){
  if(!row||typeof row.code!=='string')return false;
  if(row.sourceCode===undefined&&row.roofLocation===undefined)return !row.code.includes('@');
  return typeof row.sourceCode==='string'&&codePattern.test(row.sourceCode)&&row.roofLocation!==undefined&&
    validStoredRoofLocation(row)&&scopeLineKey(row.sourceCode,row.roofLocation)===row.code;
}
export function sameRowLocation(row,side){
  return side===null||(side&&validStoredRoofLocation(side)&&side.code===(row.sourceCode??row.code)&&
    scopeLineKey(side.code,side.roofLocation)===row.code);
}
export function scopeLineLabel(line){
  if(line.roofLocation)return (line.sourceCode??line.code)+' · '+line.roofLocation;
  // Some read-only reports retain only the approved worksheet's line key.
  const qualified=/^([A-Z0-9][A-Z0-9._-]{0,39})@((?:[0-9a-f]{2}){1,320})$/.exec(line.code);
  if(qualified){
    try{
      const bytes=Uint8Array.from(qualified[2].match(/../g),pair=>parseInt(pair,16));
      const location=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      if(location&&scopeLineKey(qualified[1],location)===line.code)return qualified[1]+' · '+location;
    }catch{/* Noncanonical legacy labels keep their original text. */}
  }
  return line.code;
}
export function validLinkedLocation(line){
  if(!line||typeof line.code!=='string')return false;
  if(line.sourceCode!==undefined||line.roofLocation!==undefined)return validRowLocation(line);
  return !line.code.includes('@')||scopeLineLabel(line)!==line.code;
}
