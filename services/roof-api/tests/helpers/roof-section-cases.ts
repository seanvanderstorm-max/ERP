import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {serviceTicketFixture} from './service-ticket-fixture.js';

type Fixture = Awaited<ReturnType<typeof serviceTicketFixture>>;
type Values = Record<string,string|number>;
type CaseFields = Record<string,string|number|{$ref:string}>;
export type SectionCase = {
  kind:string;
  requires?:string[];
  values:CaseFields;
  invalid?:CaseFields;
  successThenInvalid?:CaseFields;
};
export const registrationValues = {
  name:'North section', location:'North wing', roofSystem:'TPO membrane', description:'Upper roof over the warehouse'
};

export const sectionCases:Record<string,SectionCase> = {
  P7DI: {kind:'register', values:registrationValues},
  P7DJ: {
    kind: "installation",
    requires: [],
    values: {"basis": "Documented", "installedOn": "2017-10-19", "source": "2017 completion packet"},
    invalid: {"basis": "Unknown"},
  },
  P7DK: {
    kind: "installed_product",
    requires: ["P7DJ"],
    values: {"installation": {"$ref": "P7DJ"}, "component": "Roof covering", "manufacturer": "Example membrane company", "product": "60 mil TPO", "lot": "LOT-6", "source": "Container label 17"},
    invalid: {"component": "Unlisted"},
    successThenInvalid: {},
  },
  P7DL: {
    kind: "roof_assembly",
    requires: [],
    values: {"method": "Core sample", "substrate": "Steel deck", "layers": 2, "observedOn": "2025-05-01", "evidence": "North curb, core 02"},
    invalid: {"method": "Inaccessible"},
  },
  P7DM: {
    kind: "service_link",
    requires: [],
    values: {"ticket": {"$ref": "ticket"}, "relationship": "Repair", "reason": "Ticket concerns the low-slope north addition"},
    invalid: {"relationship": "Other job"},
    successThenInvalid: {},
  },
  P7DN: {
    kind: "section_inspection",
    requires: [],
    values: {"method": "On-roof visual", "extent": "Partially inspected", "inspector": "Synthetic field lead", "inspectedOn": "2025-05-01", "observations": "Checked membrane and visible flashings", "limitations": "North gutter obscured"},
    invalid: {"limitations": ""},
  },
  P7DO: {
    kind: "section_finding",
    requires: ["P7DN"],
    values: {"inspection": {"$ref": "P7DN"}, "category": "Flashing", "location": "West parapet", "finding": "Lifted corner at counterflashing", "action": "Corrective work", "followUpOn": "2025-05-08"},
    invalid: {"followUpOn": "2020-01-01"},
  },
  P7DP: {
    kind: "section_repair",
    requires: ["P7DO", "P7DM"],
    values: {"finding": {"$ref": "P7DO"}, "service": {"$ref": "P7DM"}, "completedOn": "2025-05-06", "technician": "Synthetic crew lead", "work": "Resecured flashing at the west parapet"},
    invalid: {"completedOn": "2019-01-01"},
    successThenInvalid: {},
  },
  P7DQ: {
    kind: "repair_verification",
    requires: ["P7DP"],
    values: {"repair": {"$ref": "P7DP"}, "checkedOn": "2025-05-07", "reviewer": "Synthetic field supervisor", "method": "Visual examination", "outcome": "Verified"},
    invalid: {"outcome": "Further repair needed"},
  },
  P7DR: {
    kind: "coverage_record",
    requires: ["P7DK"],
    values: {"product": {"$ref": "P7DK"}, "coverageType": "Manufacturer product", "provider": "Example membrane company", "reference": "TEST-W17", "startsOn": "2017-10-19", "endsOn": "2037-10-18", "exclusions": "See sections 2–4 of the warranty"},
    invalid: {"endsOn": "2016-01-01"},
    successThenInvalid: {},
  },
  P7DS: {
    kind: "coverage_claim",
    requires: ["P7DR", "P7DO"],
    values: {"coverage": {"$ref": "P7DR"}, "finding": {"$ref": "P7DO"}, "reference": "CASE-940", "submittedOn": "2025-05-06", "reportedBy": "Synthetic coordinator", "evidence": "Submitted repair and inspection packet"},
    invalid: {"submittedOn": "2019-01-01"},
    successThenInvalid: {},
  },
  P7DT: {
    kind: "coverage_response",
    requires: ["P7DS"],
    values: {"claim": {"$ref": "P7DS"}, "respondedOn": "2025-05-07", "decision": "Partially accepted", "source": "CASE-940 letter 2", "decisionDetail": "Approved the membrane repair only"},
    invalid: {"decision": "Evidence requested"},
  },
  P7DU: {
    kind: "warranty_remedy",
    requires: ["P7DT"],
    values: {"decision": {"$ref": "P7DT"}, "remedy": "Replacement material", "receivedOn": "2025-05-12", "reference": "TEST-DEL-140", "detail": "One membrane roll delivered to job"},
    invalid: {"receivedOn": "2025-05-01"},
    successThenInvalid: {},
  },
  P7DV: {
    kind: "agreement_draft",
    requires: [],
    values: {"reference": "TEST-SA-14", "contact": "Synthetic property manager", "startsOn": "2025-05-01", "endsOn": "2025-12-31", "frequencyDays": 90, "included": "Inspect membrane, drains and flashings", "excluded": "Replacement materials and corrective labor", "billingReference": "Annual billing per service order SA-14", "renewalTerms": "Renewal by written approval, fees per renewed terms"},
    invalid: {"endsOn": "2020-01-01"},
    successThenInvalid: {},
  },
  P7DW: {
    kind: "agreement_start",
    requires: ["P7DV"],
    values: {"agreement": {"$ref": "P7DV"}, "authorizedOn": "2025-05-01", "authorizedBy": "Synthetic building manager", "source": "Signed maintenance packet SA-14 p4"},
    invalid: {"authorizedOn": "2026-01-01"},
    successThenInvalid: {},
  },
  P7DX: {
    kind: "agreement_change",
    requires: ["P7DW"],
    values: {"agreement": {"$ref": "P7DV"}, "startsOn": "2025-06-01", "endsOn": "2025-12-31", "frequencyDays": 60, "included": "Inspect membrane, drains and flashings", "excluded": "Replacement materials and corrective labor", "billingReference": "Annual billing per service order SA-14", "authorizedOn": "2025-05-28", "authorizedBy": "Synthetic manager", "source": "SA-14 amendment 1", "reason": "Added summer inspections"},
    invalid: {"startsOn": "2024-01-01"},
    successThenInvalid: {},
  },
  P7DY: {
    kind: "agreement_renew",
    requires: ["P7DW"],
    values: {"agreement": {"$ref": "P7DV"}, "startsOn": "2026-01-01", "endsOn": "2026-12-31", "frequencyDays": 90, "included": "Inspect membrane, drains and flashings", "excluded": "Replacement materials and corrective labor", "billingReference": "Annual billing per service order SA-14", "authorizedOn": "2025-10-15", "authorizedBy": "Synthetic manager", "source": "SA-14 2026 renewal"},
    invalid: {"startsOn": "2025-11-01"},
    successThenInvalid: {},
  },
  P7DZ: {
    kind: "agreement_end",
    requires: ["P7DW"],
    values: {"agreement": {"$ref": "P7DV"}, "endedOn": "2025-07-01", "reason": "Customer cancellation", "source": "SA-14 cancellation letter", "detail": "Owner transferred maintenance to its facility team"},
    invalid: {"endedOn": "2020-01-01"},
    successThenInvalid: {},
  },
  P7EA: {
    kind: "visit_due",
    requires: ["P7DW"],
    values: {"version": {"$ref": "P7DW"}, "dueOn": "2025-08-01", "owner": "Synthetic facilities lead", "scope": "Inspect north roof drain and wall flashings"},
    invalid: {"dueOn": "2026-02-01"},
    successThenInvalid: {},
  },
  P7EB: {
    kind: "visit_rebook",
    requires: ["P7EA"],
    values: {"visit": {"$ref": "P7EA"}, "dueOn": "2025-08-05", "confirmedBy": "Synthetic facilities lead", "reason": "Property required a different access day"},
    invalid: {"dueOn": "2025-08-01"},
    successThenInvalid: {},
  },
  P7EC: {
    kind: "visit_done",
    requires: ["P7EA", "P7DM"],
    values: {"visit": {"$ref": "P7EA"}, "service": {"$ref": "P7DM"}, "completedOn": "2025-08-01", "technician": "Synthetic maintenance technician", "result": "Partial completion", "work": "Checked drain and counterflashing", "remaining": "One drain guard needs cleaning"},
    invalid: {"remaining": ""},
    successThenInvalid: {},
  },
  P7ED: {
    kind: "visit_missed",
    requires: ["P7EA"],
    values: {"visit": {"$ref": "P7EA"}, "decidedOn": "2025-08-02", "outcome": "Missed appointment", "owner": "Synthetic dispatcher", "reason": "Manager could not provide access"},
    invalid: {"decidedOn": "2025-07-01"},
    successThenInvalid: {},
  },
  P7EE: {
    kind: "visit_followup",
    requires: ["P7EC"],
    values: {"outcome": {"$ref": "P7EC"}, "owner": "Synthetic maintenance lead", "dueOn": "2025-08-06", "action": "Arrange drain guard cleaning with facilities"},
    invalid: {"dueOn": "2025-07-01"},
    successThenInvalid: {},
  },
  P7EF: {
    kind: "followup_close",
    requires: ["P7EE"],
    values: {"followup": {"$ref": "P7EE"}, "closedOn": "2025-08-07", "resolution": "Work completed", "reviewedBy": "Synthetic maintenance lead", "evidence": "Facilities confirmation of drain guard cleaning"},
    invalid: {"closedOn": "2025-06-01"},
    successThenInvalid: {},
  },
  P7EG: {
    kind: "drainage_service",
    requires: ["P7DN"],
    values: {"inspection": {"$ref": "P7DN"}, "component": "Internal drain", "location": "East low point", "servicedOn": "2025-05-07", "result": "Restricted", "work": "Removed loose debris and observed slow flow", "dueOn": "2025-05-09"},
    invalid: {"dueOn": ""},
  },
  P7EH: {
    kind: "condition_review",
    requires: ["P7DN"],
    values: {"inspection": {"$ref": "P7DN"}, "reviewedOn": "2025-05-09", "reviewer": "Synthetic inspection manager", "condition": "Watch condition", "basis": "Review observed flashing movement in fall", "nextOn": "2025-10-01"},
    invalid: {"nextOn": "2025-05-09"},
  },
  P7EI: {
    kind: "retire",
    requires: ["P7DJ"],
    values: {"retiredOn": "2025-10-01", "reason": "Roof system replaced", "source": "Synthetic completion report R-94", "detail": "Former north addition system replaced"},
    invalid: {"retiredOn": "2016-01-01"},
  },
  P7FS: {
    kind: "registration_requirement",
    requires: ["P7DR"],
    values: {"coverage": {"$ref": "P7DR"}, "reviewedOn": "2025-05-01", "requirement": "Required", "dueOn": "2025-05-30", "owner": "Warranty desk", "source": "Provider manual WR-4", "basis": "File before start-up inspection cutoff"},
    invalid: {"dueOn": ""},
    successThenInvalid: {},
  },
  P7FT: {
    kind: "registration_application",
    requires: ["P7FS"],
    values: {"requirement": {"$ref": "P7FS"}, "submittedOn": "2025-05-02", "channel": "Provider portal", "submittedBy": "Warranty coordinator", "reference": "REG-81", "source": "Portal filing receipt WR-81"},
    invalid: {"submittedOn": "2025-06-01"},
    successThenInvalid: {},
  },
  P7FU: {
    kind: "registration_reply",
    requires: ["P7FT"],
    values: {"submission": {"$ref": "P7FT"}, "receivedOn": "2025-05-05", "status": "Returned for correction", "providerRef": "WR-81 notice A", "source": "Provider correction letter 5", "detail": "Submit a clearer installation photo", "owner": "Warranty coordinator", "dueOn": "2025-05-20"},
    invalid: {"dueOn": ""},
    successThenInvalid: {},
  },
  P7FV: {
    kind: "registration_resubmission",
    requires: ["P7FU"],
    values: {"application": {"$ref": "P7FT"}, "reply": {"$ref": "P7FU"}, "submittedOn": "2025-05-06", "submittedBy": "Warranty coordinator", "reference": "WR-81 revision 2", "source": "Corrected portal receipt", "changes": "Replaced installation photograph"},
    invalid: {"submittedOn": "2025-05-04"},
    successThenInvalid: {},
  },
  P7FW: {
    kind: "coverage_start_evidence",
    requires: ["P7DR"],
    values: {"coverage": {"$ref": "P7DR"}, "installation": {"$ref": "P7DJ"}, "reviewedOn": "2025-05-04", "trigger": "Installation", "result": "Documented", "effectiveOn": "2017-10-19", "source": "Installation certificate 17", "basis": "Recorded completion date matches section product installation"},
    invalid: {"effectiveOn": "2017-10-18"},
    successThenInvalid: {},
  },
  P7FX: {
    kind: "exclusion_review",
    requires: ["P7DS"],
    values: {"claim": {"$ref": "P7DS"}, "coverage": {"$ref": "P7DR"}, "reviewedOn": "2025-05-07", "clause": "Section 2.1", "result": "Needs clarification", "source": "Technical review file 91", "basis": "Scope of flashing responsibility needs confirmation", "owner": "Office lead", "dueOn": "2025-05-13"},
    invalid: {"owner": ""},
    successThenInvalid: {},
  },
  P7FY: {
    kind: "claim_evidence_request",
    requires: ["P7DS"],
    values: {"claim": {"$ref": "P7DS"}, "requestedOn": "2025-05-07", "item": "Letter WR-91 item 1", "description": "Photo of west parapet before repairs", "owner": "Service coordinator", "dueOn": "2025-05-14", "source": "Provider request WR-91"},
    invalid: {"dueOn": "2025-05-01"},
    successThenInvalid: {},
  },
  P7FZ: {
    kind: "claim_evidence_delivery",
    requires: ["P7FY"],
    values: {"request": {"$ref": "P7FY"}, "deliveredOn": "2025-05-08", "result": "Complete", "deliveredBy": "Office desk", "source": "Provider portal receipt WR91-1", "contents": "Uploaded west parapet photo set"},
    invalid: {"deliveredOn": "2025-05-01"},
    successThenInvalid: {},
  },
  P7GA: {
    kind: "cause_investigation",
    requires: ["P7DS"],
    values: {"claim": {"$ref": "P7DS"}, "inspection": {"$ref": "P7DN"}, "investigatedOn": "2025-05-06", "investigator": "Field supervisor", "confidence": "Supported finding", "observations": "Section inspection showed movement at the lap", "cause": "Fastener withdrawal observed at the exposed lap", "source": "Investigative report 9"},
    invalid: {"cause": ""},
    successThenInvalid: {},
  },
  P7GB: {
    kind: "claim_corrective_plan",
    requires: ["P7GA"],
    values: {"investigation": {"$ref": "P7GA"}, "plannedOn": "2025-05-06", "owner": "Service lead", "dueOn": "2025-05-12", "work": "Re-secure and reseal flashing", "criteria": "Lap remains secure during hand probe", "source": "Work plan WP-15"},
    invalid: {"dueOn": "2025-05-05"},
    successThenInvalid: {},
  },
  P7GC: {
    kind: "claim_work_verification",
    requires: ["P7GB", "P7DQ"],
    values: {"plan": {"$ref": "P7GB"}, "verification": {"$ref": "P7DQ"}, "reviewedOn": "2025-05-08", "result": "Met", "basis": "Field verification confirms flashing secured", "source": "Verification file 21"},
    invalid: {"reviewedOn": "2025-05-01"},
    successThenInvalid: {},
  },
  P7GD: {
    kind: "claim_follow_up",
    requires: ["P7DS"],
    values: {"claim": {"$ref": "P7DS"}, "contactedOn": "2025-05-08", "contact": "Provider warranty desk", "status": "Awaiting provider", "detail": "Provider requested review by technical lead", "source": "Call note 21", "owner": "Warranty lead", "dueOn": "2025-05-15"},
    invalid: {"owner": ""},
    successThenInvalid: {},
  },
  P7GE: {
    kind: "claim_appeal",
    requires: ["P7DT"],
    values: {"decision": {"$ref": "P7DT"}, "submittedOn": "2025-05-09", "reference": "WR-81 appeal 1", "grounds": "Request review of the excluded flashing", "owner": "Warranty lead", "dueOn": "2025-05-21", "source": "Provider appeal receipt"},
    invalid: {"submittedOn": "2025-05-03"},
    successThenInvalid: {},
  },
  P7GF: {
    kind: "appeal_update",
    requires: ["P7GE"],
    values: {"appeal": {"$ref": "P7GE"}, "receivedOn": "2025-05-10", "status": "Acknowledged", "detail": "Appeal is queued for a technical review", "source": "Portal notice WR-81A", "owner": "Warranty lead", "dueOn": "2025-05-23"},
    invalid: {"status": "Decision issued"},
    successThenInvalid: {},
  },
  P7GG: {
    kind: "remedy_verification",
    requires: ["P7DU"],
    values: {"remedy": {"$ref": "P7DU"}, "verifiedOn": "2025-05-13", "result": "Fulfilled", "reviewer": "Service supervisor", "detail": "Membrane roll matches provider delivery authorization", "source": "Verified packing list V-12"},
    invalid: {"verifiedOn": "2025-05-04"},
    successThenInvalid: {},
  },
  P7GH: {
    kind: "claim_closeout",
    requires: ["P7GG"],
    values: {"claim": {"$ref": "P7DS"}, "decision": {"$ref": "P7DT"}, "recordedOn": "2025-05-14", "state": "Close", "reviewer": "Warranty lead", "reason": "Limited approved remedy verified and remaining disputed scope reviewed", "source": "Closure file WR-81"},
    invalid: {"recordedOn": "2025-05-04"},
    successThenInvalid: {},
  },
  P7GI: {
    kind: "agreement_asset",
    requires: ["P7DW"],
    values: {"version": {"$ref": "P7DW"}, "assetTag": "North drain 14", "location": "North parapet bay 4", "effectiveOn": "2025-05-01", "covered": "Strainer and drain bowl cleaning", "exclusions": "Leader and underground piping excluded", "source": "Maintenance schedule appendix A"},
    invalid: {"effectiveOn": "2024-01-01"},
    successThenInvalid: {},
  },
  P7GJ: {
    kind: "service_allowance",
    requires: ["P7GI"],
    values: {"asset": {"$ref": "P7GI"}, "code": "DRAIN-CLEAN", "unit": "Cleaning", "units": 4, "fromOn": "2025-05-01", "throughOn": "2025-12-31", "scope": "One unit per drain bowl serviced", "source": "Appendix A line 4"},
    invalid: {"throughOn": "2024-11-01"},
    successThenInvalid: {},
  },
  P7GK: {
    kind: "allowance_use",
    requires: ["P7GJ", "P7EC"],
    values: {"allowance": {"$ref": "P7GJ"}, "completion": {"$ref": "P7EC"}, "units": 2, "workRef": "Work order 701 line 4", "work": "Two documented drain cleanings", "partialBasis": "Signed field log lists two drain bowls cleaned"},
    invalid: {"units": 5},
    successThenInvalid: {},
  },
  P7GL: {
    kind: "allowance_restore",
    requires: ["P7GK"],
    values: {"use": {"$ref": "P7GK"}, "correctedOn": "2025-08-04", "source": "Office check A-14", "reason": "The technician listed one drain twice"},
    invalid: {"correctedOn": "2025-05-01"},
    successThenInvalid: {},
  },
  P7GM: {
    kind: "billing_milestone",
    requires: ["P7DW"],
    values: {"version": {"$ref": "P7DW"}, "code": "SERVICE-08", "trigger": "Calendar date", "dueOn": "2025-08-01", "owner": "Agreement desk", "source": "Billing schedule item 8"},
    invalid: {"trigger": "Completed visit"},
    successThenInvalid: {},
  },
  P7GN: {
    kind: "milestone_evidence",
    requires: ["P7GM"],
    values: {"milestone": {"$ref": "P7GM"}, "deliveredOn": "2025-08-02", "replyOn": "2025-08-05", "recipient": "Controller desk", "source": "Service evidence packet 52", "basis": "Supplied the calendar milestone and customer service statement"},
    invalid: {"deliveredOn": "2025-07-31"},
    successThenInvalid: {},
  },
  P7GO: {
    kind: "milestone_receipt",
    requires: ["P7GN"],
    values: {"delivery": {"$ref": "P7GN"}, "receivedOn": "2025-08-04", "outcome": "Accepted", "controller": "Office controller", "source": "Controller response 52", "findings": "Source documentation received"},
    invalid: {"outcome": "Returned"},
    successThenInvalid: {},
  },
  P7GP: {
    kind: "renewal_notice",
    requires: ["P7DW"],
    values: {"version": {"$ref": "P7DW"}, "noticeOn": "2025-11-01", "contact": "Building representative", "owner": "Service coordinator", "method": "Email", "source": "SA-14 renewal clause 6"},
    invalid: {"noticeOn": "2026-04-01"},
    successThenInvalid: {},
  },
  P7GQ: {
    kind: "renewal_contact",
    requires: ["P7GP"],
    values: {"notice": {"$ref": "P7GP"}, "contactedOn": "2025-10-30", "outcome": "Notice delivered", "contact": "Property manager", "replyOn": "2025-11-06", "owner": "Service coordinator", "source": "Email record RN-14"},
    invalid: {"replyOn": "2025-05-01"},
    successThenInvalid: {},
  },
  P7GR: {
    kind: "renewal_intent",
    requires: ["P7GQ"],
    values: {"contact": {"$ref": "P7GQ"}, "decidedOn": "2025-11-03", "outcome": "Wants renewal", "representative": "Building manager", "source": "Reply RN-14", "response": "Send the renewal for signature", "owner": "Service coordinator", "followUpOn": "2025-11-12"},
    invalid: {"decidedOn": "2025-01-01"},
    successThenInvalid: {},
  },
  P7GS: {
    kind: "visit_access_plan",
    requires: ["P7EA"],
    values: {"booking": {"$ref": "P7EA"}, "preparedOn": "2025-07-29", "contact": "Facilities desk", "entryPoint": "North stair tower hatch", "window": "08:00–10:00", "owner": "Dispatch desk", "instructions": "Meet facilities at reception for an escort", "source": "Facilities access message 81"},
    invalid: {"preparedOn": "2025-08-03"},
    successThenInvalid: {},
  },
  P7GT: {
    kind: "visit_access_reply",
    requires: ["P7GS"],
    values: {"plan": {"$ref": "P7GS"}, "repliedOn": "2025-07-30", "outcome": "Confirmed", "contact": "Facilities lead", "source": "Booking acknowledgment 81", "detail": "Escort confirmed"},
    invalid: {"outcome": "Denied"},
    successThenInvalid: {},
  },
  P7GU: {
    kind: "visit_exception",
    requires: ["P7EA"],
    values: {"visit": {"$ref": "P7EA"}, "openedOn": "2025-07-29", "category": "Site restriction", "reference": "Site issue 41", "owner": "Service supervisor", "dueOn": "2025-07-31", "problem": "Site requires an updated access certificate"},
    invalid: {"dueOn": "2025-01-01"},
    successThenInvalid: {},
  },
  P7GV: {
    kind: "visit_exception_resolution",
    requires: ["P7GU"],
    values: {"exception": {"$ref": "P7GU"}, "resolvedOn": "2025-07-30", "outcome": "Issue cleared", "reviewer": "Service supervisor", "source": "Updated certificate 41", "resolution": "Facilities accepted the corrected certificate"},
    invalid: {"outcome": "Alternative approved"},
    successThenInvalid: {},
  },
  P7GW: {
    kind: "visit_readiness",
    requires: ["P7GT"],
    values: {"confirmation": {"$ref": "P7GT"}, "reviewedOn": "2025-07-31", "manager": "Service lead", "crew": "Maintenance team A", "source": "Readiness review 81", "brief": "Checked roof access, arrival window and inspection scope"},
    invalid: {"reviewedOn": "2025-06-01"},
    successThenInvalid: {},
  },
};

export function sectionTestApi(f:Fixture){
  const base='/v1/jobs/'+f.job.id+'/roof-sections';
  return {
    base,
    get:(suffix='',actor='writer')=>f.app.inject({url:base+suffix,headers:{authorization:actor}}),
    post:(suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>f.app.inject({
      method:'POST',url:base+suffix,headers:{authorization:actor,'idempotency-key':key},payload
    })
  };
}

export function caseValues(fields:CaseFields,refs:Map<string,string>):Values{
  return Object.fromEntries(Object.entries(fields).map(([key,value])=>{
    if(typeof value!=='object')return [key,value];
    const id=refs.get(value.$ref);
    assert.ok(id,'Missing fixture prerequisite '+value.$ref);
    return [key,id];
  }));
}

export async function sectionPrerequisites(f:Fixture,phase:string,name=registrationValues.name){
  const scenario=sectionCases[phase];
  assert.ok(scenario,'Unknown section case '+phase);
  const api=sectionTestApi(f);
  const result=await api.post('',{jobRevision:f.job.revision,values:{...registrationValues,name}});
  assert.equal(result.statusCode,201,result.body);
  let section=result.json().section;
  const refs=new Map<string,string>([['P7DI',result.json().event.id]]);
  const active=new Set<string>();

  async function seed(key:string){
    if(refs.has(key))return;
    assert.ok(!active.has(key),'Cyclic section fixture '+key);
    const s=sectionCases[key];
    assert.ok(s,'Missing section fixture '+key);
    active.add(key);
    await dependencies(s);
    const saved=await api.post('/'+section.id+'/observations/'+s.kind,{
      expectedRevision:section.revision,expectedSha256:section.latestSha256,values:caseValues(s.values,refs)
    });
    assert.equal(saved.statusCode,201,saved.body);
    section=saved.json().section;
    refs.set(key,saved.json().event.id);
    active.delete(key);
  }
  async function dependencies(s:SectionCase){
    for(const key of s.requires??[])await seed(key);
    if(!refs.has('ticket')&&Object.values(s.values).some(v=>typeof v==='object'&&v.$ref==='ticket')){
      refs.set('ticket',(await f.open()).id);
    }
  }
  await dependencies(scenario);
  return {api,section,refs,values:caseValues(scenario.values,refs)};
}
