import type {ServiceEvent} from './forms.js';

// A return visit can be reported before a date is assigned. In that case the
// most recent explicitly scheduled visit still supplies the crew's date.
export const scheduledVisitKinds=['appointment','rebook','return_visit','weather_release'];
export function latestScheduledVisit(events:ServiceEvent[]){
  return events.findLast(e=>scheduledVisitKinds.includes(e.kind)&&typeof e.values.visitOn==='string');
}
