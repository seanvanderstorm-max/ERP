import type {ServiceForm} from './forms.js';

function minuteOfDay(value:string|number){
  if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return null;
  return Number(value.slice(0,2))*60+Number(value.slice(3));
}

export function serviceLaborMinutes(startTime:string|number,endTime:string|number){
  const start=minuteOfDay(startTime),end=minuteOfDay(endTime);
  return start===null||end===null||end<=start?null:end-start;
}

export const technicianKey=(value:string|number)=>String(value).normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();

export const costingForms:ServiceForm[]=[
  {
    kind:'labor_time',title:'Record technician time',
    fields:[
      {key:'technician',label:'Technician name or staff ID',type:'text',required:true,max:160},
      {key:'workedOn',label:'Onsite work date',type:'date',required:true,datePolicy:'observed'},
      {key:'startTime',label:'Start time at site',type:'time',required:true},
      {key:'endTime',label:'End time at site',type:'time',required:true},
      {key:'work',label:'Work performed',type:'textarea',required:true,max:4000}
    ],
    validate(values,history){
      if(String(values.workedOn)<String(history[0]!.values.reportedOn))return 'The onsite work date cannot precede the service call.';
      if(!serviceLaborMinutes(values.startTime!,values.endTime!))return 'Enter a start and later end time on the same day in 24-hour HH:MM format.';
      const worker=technicianKey(values.technician!);
      const corrected=new Set(history.filter(e=>e.kind==='labor_void').map(e=>e.values.labor));
      const overlap=history.some(e=>e.kind==='labor_time'&&!corrected.has(e.id)&&e.values.workedOn===values.workedOn&&
        technicianKey(e.values.technician!)===worker&&e.values.startTime!<values.endTime!&&values.startTime!<e.values.endTime!);
      if(overlap)return 'This technician already has time recorded on this ticket during that interval.';
    },
    summarize(values){
      const minutes=serviceLaborMinutes(values.startTime!,values.endTime!)!;
      return minutes+(minutes===1?' minute':' minutes')+' of onsite work';
    }
  }
];
