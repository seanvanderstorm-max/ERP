export const scopeStatuses={included:'Included',excluded:'Excluded'};

export function enteredScopeInclusion(row,label){
  const status=row.scopeStatus??'',reason=row.scopeReason??'';
  if(!status&&reason==='')return {};
  if(!Object.hasOwn(scopeStatuses,status)||typeof reason!=='string'||!reason.trim()||reason.trim().length>200||/[\x00-\x1f\x7f]/.test(reason))
    throw Error(label+' needs an inclusion or exclusion and a source reason of up to 200 characters.');
  return {scopeStatus:status,scopeReason:reason.trim()};
}

export function validStoredInclusion(line){
  if(line.scopeStatus===undefined&&line.scopeReason===undefined)return true;
  if(typeof line.scopeStatus!=='string'||typeof line.scopeReason!=='string')return false;
  try{return enteredScopeInclusion(line,'Line').scopeReason===line.scopeReason;}catch{return false;}
}
