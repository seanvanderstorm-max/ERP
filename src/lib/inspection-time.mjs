// Convert wall time through explicit IANA rules. No browser/system-zone assumption.
const parts=(instant,zone)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(instant)).map(p=>[p.type,p.value]));
export function inspectionLocalTime(instant,zone){const p=parts(instant,zone);return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;}
export function resolveInspectionTime(local,zone,occurrence=''){
 if(typeof local!=='string'||!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))throw Error('Choose a valid local date and time.');
 const wall=Date.parse(local+':00Z');if(!Number.isFinite(wall)||new Date(wall).toISOString().slice(0,16)!==local)throw Error('Choose a valid local date and time.');
 let offsets;
 try{offsets=new Set([-48,-24,0,24,48].map(hours=>{const t=wall+hours*3600000;return Date.parse(inspectionLocalTime(t,zone)+':00Z')-t;}));}catch{throw Error('Choose a valid IANA timezone.');}
 const matches=[...offsets].map(offset=>wall-offset).filter(t=>inspectionLocalTime(t,zone)===local).sort((a,b)=>a-b);
 if(!matches.length)throw Error('This local time does not exist because the clocks move forward. Choose another time.');
 if(matches.length>1&&!['earlier','later'].includes(occurrence))throw Error('This local time occurs twice. Choose the earlier or later occurrence.');
 return new Date(occurrence==='later'?matches.at(-1):matches[0]).toISOString();
}

export function savedOccurrence(instant,zone){
 if(!instant)return '';
 const local=inspectionLocalTime(instant,zone);
 const earlier=resolveInspectionTime(local,zone,'earlier'),later=resolveInspectionTime(local,zone,'later');
 if(earlier===later)return '';
 return Math.floor(Date.parse(instant)/60000)===Date.parse(later)/60000?'later':'earlier';
}

export function resolveEditedTime(local,zone,occurrence,original){
 const selected=resolveInspectionTime(local,zone,occurrence);
 if(original&&Math.floor(Date.parse(original)/60000)===Date.parse(selected)/60000)
   return new Date(original).toISOString();
 return selected;
}

export function editableInterval(interval,zone){
 const {start,end}=interval;
 return {start:start?inspectionLocalTime(start,zone):'',end:end?inspectionLocalTime(end,zone):'',
   startOccurrence:savedOccurrence(start,zone),endOccurrence:savedOccurrence(end,zone),original:interval};
}
