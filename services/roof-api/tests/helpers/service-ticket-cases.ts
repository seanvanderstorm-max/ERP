import assert from 'node:assert/strict';
import {openingValues,type serviceTicketFixture,type TicketValues} from './service-ticket-fixture.js';

export type ServiceCaseFields=Record<string,string|number|boolean|null|{$ref:string;field?:'revision'|'sha256'}>;
export type ServiceCase={kind:string;values:ServiceCaseFields;requires?:string[];invalid?:ServiceCaseFields;invalidStatus?:number;
  status?:'open'|'closed';summary?:string;successThenInvalid?:ServiceCaseFields;successThenInvalidStatus?:number};
type Fixture=Awaited<ReturnType<typeof serviceTicketFixture>>;
export const serviceCases:Record<string,ServiceCase>={
  P7CB:{kind:'intake',values:openingValues},
  P7EL:{
    kind:'labor_time',
    values:{technician:'Tech 14',workedOn:'2025-05-01',startTime:'08:35',endTime:'10:10',work:'Traced moisture at the east parapet.'},
    invalid:{endTime:'08:30'},summary:'95 minutes of onsite work',successThenInvalid:{technician:'tech   14'}
  },
  P7CC: {
    kind: "triage",
    requires: [],
    values: {"category": "Leak investigation", "priority": "Urgent", "assessment": "Fixture triage assessment", "reviewedOn": "2025-05-01"},
    invalid: {"reviewedOn": "2020-01-01"},
    status: "open",
  },
  P7CD: {
    kind: "assignment",
    requires: [],
    values: {"technician": "Fixture assigned technician", "trade": "Service crew", "assignedOn": "2025-05-01", "brief": "Fixture assignment instructions"},
    invalid: {"assignedOn": "2020-01-01"},
    status: "open",
  },
  P7CE: {
    kind: "callback",
    requires: [],
    values: {"contact": "Fixture person contacted", "outcome": "Left voicemail", "calledOn": "2025-05-01", "followUpOn": "2025-05-01", "note": "Fixture call notes"},
    invalid: {"followUpOn": "2020-01-01"},
    status: "open",
  },
  P7CF: {
    kind: "appointment",
    requires: [],
    values: {"visitOn": "2025-06-01", "window": "Morning", "contact": "Fixture confirming contact", "instructions": "Fixture visit purpose"},
    invalid: {"visitOn": "2020-01-01"},
    status: "open",
  },
  P7CG: {
    kind: "rebook",
    requires: ["P7CF"],
    values: {"previousVisit": {"$ref": "P7CF"}, "visitOn": "2025-06-02", "window": "Morning", "contact": "Fixture confirming contact", "reason": "Fixture reason for rebooking"},
    invalid: {"visitOn": "2025-06-01", "window": "Morning"},
    status: "open",
    successThenInvalid: {"visitOn": "2025-06-03"},
  },
  P7CH: {
    kind: "access",
    requires: [],
    values: {"entry": "Fixture designated entry point", "contact": "Fixture arrival contact", "parking": "Fixture parking and staging location", "instructions": "Fixture arrival instructions"},
    invalid: {"entry": ""},
    status: "open",
  },
  P7CI: {
    kind: "leak",
    requires: [],
    values: {"roofArea": "Fixture roof area", "inside": "Fixture interior location", "pattern": "During rain", "observedOn": "2025-05-01", "details": "Fixture reported symptoms"},
    invalid: {"pattern": "outside-listed-options"},
    status: "open",
  },
  P7CJ: {
    kind: "exterior",
    requires: [],
    values: {"inspectedOn": "2025-05-01", "area": "Fixture area examined", "condition": "Issue observed", "finding": "Fixture exterior findings"},
    invalid: {"condition": "outside-listed-options"},
    status: "open",
  },
  P7CK: {
    kind: "interior",
    requires: [],
    values: {"inspectedOn": "2025-05-01", "room": "Fixture room or area", "condition": "Active moisture", "finding": "Fixture interior findings"},
    invalid: {"condition": "outside-listed-options"},
    status: "open",
  },
  P7CL: {
    kind: "temporary",
    requires: [],
    values: {"installedOn": "2025-05-01", "measure": "Covering", "location": "Fixture protected area", "inspectionOn": "2025-05-10", "note": "Fixture work performed"},
    invalid: {"inspectionOn": "2020-01-01"},
    status: "open",
  },
  P7CM: {
    kind: "scope",
    requires: [],
    values: {"area": "Fixture repair area", "work": "Fixture proposed work", "targetOn": "2025-05-01", "preparedBy": "Fixture prepared by"},
    invalid: {"area": ""},
    status: "open",
  },
  P7CN: {
    kind: "authorization",
    requires: ["P7CM"],
    values: {"scope": {"$ref": "P7CM"}, "decision": "Authorized", "decidedOn": "2025-05-01", "contact": "Fixture decision contact", "source": "Fixture authorization reference"},
    invalid: {"scope": "00000000-0000-4000-8000-000000000001"},
    status: "open",
  },
  P7CO: {
    kind: "material",
    requires: [],
    values: {"material": "Fixture requested material", "quantity": 5, "unit": "Roll", "neededOn": "2025-05-01", "detail": "Fixture specification"},
    invalid: {"quantity": 0},
    status: "open",
  },
  P7CP: {
    kind: "pickup",
    requires: ["P7CO"],
    values: {"request": {"$ref": "P7CO"}, "quantity": 2, "receivedOn": "2025-05-01", "source": "Fixture pickup receipt or reference", "receivedBy": "Fixture received by"},
    invalid: {"quantity": 6},
    status: "open",
    summary: "3 remaining (Roll)",
    successThenInvalid: {"quantity": 4},
  },
  P7CQ: {
    kind: "partner",
    requires: [],
    values: {"trade": "Fixture partner trade", "company": "Fixture trade partner", "contact": "Fixture responsible contact", "visitOn": "2025-05-01", "work": "Fixture work requested"},
    invalid: {"trade": ""},
    status: "open",
  },
  P7CR: {
    kind: "weather_hold",
    requires: [],
    values: {"reason": "Rain", "startedOn": "2025-05-01", "checkOn": "2025-05-01", "impact": "Fixture affected work or visit"},
    invalid: {"checkOn": "2020-01-01"},
    status: "open",
    successThenInvalid: {"impact": "Another visit"},
  },
  P7CS: {
    kind: "weather_release",
    requires: ["P7CR"],
    values: {"hold": {"$ref": "P7CR"}, "releasedOn": "2025-05-01", "visitOn": "2025-05-01", "confirmedBy": "Fixture release confirmed by", "reason": "Fixture reason for resuming"},
    invalid: {"releasedOn": "2020-01-01"},
    status: "open",
    successThenInvalid: {"reason": "Repeat release"},
  },
  P7CT: {
    kind: "repair",
    requires: [],
    values: {"completedOn": "2025-05-01", "technician": "Fixture completing technician", "area": "Fixture repaired area", "performed": "Fixture completed work"},
    invalid: {"completedOn": ""},
    status: "open",
  },
  P7CU: {
    kind: "quality",
    requires: ["P7CT"],
    values: {"repair": {"$ref": "P7CT"}, "checkedOn": "2025-05-01", "method": "Fixture verification method", "outcome": "Corrective work needed", "findings": "Fixture verification findings"},
    invalid: {"checkedOn": "2020-01-01"},
    status: "open",
  },
  P7CV: {
    kind: "correction",
    requires: ["P7CU"],
    values: {"quality": {"$ref": "P7CU"}, "owner": "Fixture responsible technician", "correctedOn": "2025-05-01", "work": "Fixture corrective work performed"},
    invalid: {"correctedOn": "2020-01-01"},
    status: "open",
    successThenInvalid: {"work": "Duplicate correction"},
  },
  P7CW: {
    kind: "walkthrough",
    requires: [],
    values: {"walkedOn": "2025-05-01", "attendee": "Fixture homeowner or representative", "result": "Accepted", "notes": "Fixture observations and outstanding items"},
    invalid: {"result": "outside-listed-options"},
    status: "open",
  },
  P7CX: {
    kind: "warranty",
    requires: [],
    values: {"provider": "Fixture warranty provider", "reference": "Fixture registration reference", "coverageStart": "2025-05-01", "coverageEnd": "2030-05-01", "description": "Fixture covered product or work"},
    invalid: {"coverageEnd": "2020-01-01"},
    status: "open",
    successThenInvalid: {},
  },
  P7CY: {
    kind: "manufacturer_claim",
    requires: ["P7CX"],
    values: {"registration": {"$ref": "P7CX"}, "reference": "Fixture manufacturer claim reference", "submittedOn": "2025-05-01", "issue": "Fixture reported defect"},
    invalid: {"registration": "00000000-0000-4000-8000-000000000001"},
    status: "open",
    successThenInvalid: {},
  },
  P7CZ: {
    kind: "manufacturer_response",
    requires: ["P7CY"],
    values: {"claim": {"$ref": "P7CY"}, "decision": "Additional information requested", "decidedOn": "2025-05-01", "source": "Fixture decision reference", "nextAction": "Fixture office next action"},
    invalid: {"decidedOn": "2020-01-01"},
    status: "open",
  },
  P7DA: {
    kind: "return_visit",
    requires: ["P7CT"],
    values: {"repair": {"$ref": "P7CT"}, "reportedOn": "2025-05-01", "issue": "Fixture recurring issue", "visitOn": "2025-05-01", "owner": "Fixture visit owner"},
    invalid: {"reportedOn": "2020-01-01"},
    status: "open",
  },
  P7DB: {
    kind: "maintenance",
    requires: [],
    values: {"dueOn": "2025-05-01", "contact": "Fixture responsible contact", "frequency": "One time", "work": "Fixture maintenance scope"},
    invalid: {"frequency": "outside-listed-options"},
    status: "open",
  },
  P7DC: {
    kind: "close",
    requires: [],
    values: {"closedOn": "2025-05-01", "disposition": "Referred to another provider", "reviewedBy": "Fixture closeout reviewer", "summary": "Fixture closeout summary"},
    invalid: {"disposition": "Repair completed"},
    status: "closed",
  },
  P7DD: {
    kind: "reopen",
    requires: ["P7DC"],
    values: {"reason": "Fixture reason for reopening", "reportedBy": "Fixture issue reported by", "reopenedOn": "2025-05-01", "followUpOn": "2025-05-01"},
    invalid: {"reopenedOn": "2020-01-01"},
    status: "open",
  },
  P7EM: {
    kind: "labor_void",
    values: {"labor": {"$ref": "P7EL"}, "voidedOn": "2025-05-02", "reason": "Clock sheet included time after leaving the job"},
    invalid: {"voidedOn": "2024-12-01"},
    requires: ["P7EL"],
    successThenInvalid: {},
  },
  P7EO: {
    kind: "part_use",
    values: {"pickup": {"$ref": "P7CP"}, "quantity": 1, "usedOn": "2025-05-02", "area": "North coping", "reference": "Crew record 28"},
    invalid: {"quantity": 3},
    requires: ["P7CP"],
    successThenInvalid: {},
  },
  P7EP: {
    kind: "part_unused",
    values: {"pickup": {"$ref": "P7CP"}, "quantity": 1, "returnedOn": "2025-05-03", "destination": "Fort Worth warehouse", "reference": "Yard receipt 92"},
    invalid: {"quantity": 2},
    requires: ["P7EO"],
    successThenInvalid: {},
  },
  P7ER: {
    kind: "service_trip",
    values: {"traveledOn": "2025-05-02", "vehicle": "Truck 7", "driver": "Pat", "startTenths": 102341, "endTenths": 102467, "allocatedTenths": 120, "reference": "Trip sheet 71", "purpose": "Round trip from yard to site"},
    invalid: {"allocatedTenths": 127},
    requires: [],
    successThenInvalid: {},
  },
  P7EV: {
    kind: "completion_ack",
    values: {"repair": {"$ref": "P7CT"}, "scope": {"$ref": "P7CM"}, "ackOn": "2025-05-03", "contact": "Site representative", "outcome": "Accepted", "reference": "Signed service ticket 44"},
    invalid: {"outcome": "Accepted with exceptions"},
    requires: ["P7CT", "P7CM"],
    successThenInvalid: {},
  },
  P7FA_MATERIAL: {
    kind: "part_quantity_void",
    requires: ["P7EO"],
    values: {"entry": {"$ref": "P7EO"}, "correctedOn": "2025-05-04", "source": "Crew inventory correction 4", "reason": "Incorrect material quantity"},
    invalid: {"correctedOn": "2024-01-01"},
    successThenInvalid: {},
  },
  P7FA_RETURN: {
    kind: "part_quantity_void",
    requires: ["P7EP"],
    values: {"entry": {"$ref": "P7EP"}, "correctedOn": "2025-05-04", "source": "Crew inventory correction 4", "reason": "Incorrect material quantity"},
    invalid: {"correctedOn": "2024-01-01"},
    successThenInvalid: {},
  },
};

export function sampleFields(values:ServiceCaseFields,events:Map<string,Record<string,string|number>>):TicketValues{
  return Object.fromEntries(Object.entries(values).map(([k,v])=>{
    if(v===null||typeof v!=='object')return [k,v];
    const event=events.get(v.$ref);assert.ok(event,'Missing prerequisite receipt '+v.$ref);
    const field=event[v.field??'id'];assert.ok(field!==undefined);
    return [k,field];
  }));
}

/** Seed only the independently specified prerequisite events; the caller exercises the action under test. */
export async function servicePrerequisites(f:Fixture,phase:string){
  const scenario=serviceCases[phase];assert.ok(scenario,'Unknown service desk test case '+phase);
  let ticket=await f.open();
  const head=await f.get('/'+ticket.id+'/history');
  assert.equal(head.statusCode,200,head.body);
  const events=new Map<string,Record<string,string|number>>([['P7CB',head.json().items[0]]]);
  const visiting=new Set<string>();
  async function seed(key:string){
    if(events.has(key))return;
    assert.ok(!visiting.has(key),'Circular case prerequisite '+key);visiting.add(key);
    const s=serviceCases[key];assert.ok(s,'Unknown prerequisite phase '+key);
    for(const predecessor of s.requires??[])await seed(predecessor);
    const res=await f.post('/'+ticket.id+'/observations/'+s.kind,{expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values:sampleFields(s.values,events)});
    assert.equal(res.statusCode,201,res.body);
    ticket=res.json().ticket;events.set(key,res.json().event);visiting.delete(key);
  }
  for(const prerequisite of scenario.requires??[])await seed(prerequisite);
  return {ticket,events,values:sampleFields(scenario.values,events)};
}
