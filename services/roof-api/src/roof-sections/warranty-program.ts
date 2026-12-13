import {claimClosureProblem} from './warranty-claims.js';
import type {SectionForm} from './forms.js';

export const warrantyProgramActions:SectionForm[] = [
  {
    kind: "registration_requirement",
    title: "Record a warranty registration requirement",
    group: "Warranty",
    requires: ["coverage_record"],
    fields: [
      {key: "coverage", label: "Section warranty terms", type: "event-reference", required: true, referenceKind: "coverage_record"},
      {key: "previous", label: "Previous registration requirement", type: "event-reference", required: false, referenceKind: "registration_requirement"},
      {key: "reviewedOn", label: "Terms review date", type: "date", required: true, datePolicy: "observed"},
      {key: "requirement", label: "Registration requirement", type: "choice", required: true, options: ["Required", "Not required", "Undetermined"]},
      {key: "dueOn", label: "Registration deadline", type: "date", required: false},
      {key: "owner", label: "Registration coordinator", type: "text", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "basis", label: "Provider requirement or outstanding question", type: "textarea", required: true},
    ],
    validate(values, history) {
      const previous=history.findLast(e=>e.kind==='registration_requirement'&&e.values.coverage===values.coverage);
      if(previous?.id!==values.previous)return 'Select the latest requirement for this warranty when revising it.';
      if(previous&&String(values.reviewedOn)<String(previous.values.reviewedOn))return 'The revision predates the previous terms review.';
      if((values.requirement==='Required')!==Boolean(values.dueOn))return 'Record the contractual deadline when registration is required.';
      if(history.some(e=>e.kind==='registration_requirement'&&e.values.coverage===values.coverage&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "registration_application",
    title: "Record an observed registration application",
    group: "Warranty",
    requires: ["registration_requirement"],
    fields: [
      {key: "requirement", label: "Current registration requirement", type: "event-reference", required: true, referenceKind: "registration_requirement"},
      {key: "submittedOn", label: "Observed submission date", type: "date", required: true, datePolicy: "observed"},
      {key: "channel", label: "Submission channel", type: "choice", required: true, options: ["Provider portal", "Email", "Mail", "Provider representative"]},
      {key: "submittedBy", label: "Person who submitted", type: "text", required: true},
      {key: "reference", label: "Application tracking reference", type: "text", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "lateReason", label: "Late submission explanation", type: "textarea", required: false},
    ],
    validate(values, history) {
      const requirement=history.find(e=>e.id===values.requirement)!;
      if(history.findLast(e=>e.kind==='registration_requirement'&&e.values.coverage===requirement.values.coverage)?.id!==requirement.id||requirement.values.requirement!=='Required')return 'Choose the current requirement for a registration that is required.';
      if(requirement.values.dueOn&&String(values.submittedOn)>String(requirement.values.dueOn)&&!values.lateReason)return 'Explain the observed late filing.';
      if(history.some(e=>e.kind==='registration_application'&&history.find(s=>s.id===e.values.requirement)?.values.coverage===requirement.values.coverage))return 'This warranty already has an application. Record the provider response or corrected filing.';
    },
  },
  {
    kind: "registration_reply",
    title: "Record the provider’s registration confirmation or return",
    group: "Warranty",
    requires: ["registration_application"],
    fields: [
      {key: "submission", label: "Observed registration filing", type: "event-reference", required: true, referenceKinds: ["registration_application", "registration_resubmission"]},
      {key: "receivedOn", label: "Provider response date", type: "date", required: true, datePolicy: "observed"},
      {key: "status", label: "Provider registration response", type: "choice", required: true, options: ["Received for processing", "Confirmed registered", "Returned for correction"]},
      {key: "providerRef", label: "Provider registration or response reference", type: "text", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "detail", label: "Provider wording", type: "textarea", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const submission=history.find(e=>e.id===values.submission)!;
      const root=submission.kind==='registration_application'?submission.id:submission.values.application;
      if(history.findLast(e=>e.id===root||e.kind==='registration_resubmission'&&e.values.application===root)?.id!==submission.id)return 'Choose the latest filing attempt for this application.';
      if(String(values.receivedOn)<String(submission.values.submittedOn))return 'The date precedes the referenced source.';
      const prior=history.findLast(e=>e.kind==='registration_reply'&&e.values.submission===submission.id);
      if(prior&&(prior.values.status!=='Received for processing'||String(prior.values.receivedOn)>String(values.receivedOn)))return 'The filing already has a later or final provider response.';
      if(values.status==='Returned for correction'&&(!values.owner||!values.dueOn))return 'Assign the correction and record its due date.';
      if(values.dueOn&&values.receivedOn&&String(values.dueOn)<String(values.receivedOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='registration_reply'&&e.values.submission===values.submission&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "registration_resubmission",
    title: "Record a corrected registration filing",
    group: "Warranty",
    requires: ["registration_reply"],
    fields: [
      {key: "application", label: "Original registration application", type: "event-reference", required: true, referenceKind: "registration_application"},
      {key: "reply", label: "Provider correction request", type: "event-reference", required: true, referenceKind: "registration_reply"},
      {key: "submittedOn", label: "Corrected submission date", type: "date", required: true, datePolicy: "observed"},
      {key: "submittedBy", label: "Person who refiled", type: "text", required: true},
      {key: "reference", label: "Corrected filing reference", type: "text", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "changes", label: "Corrections supplied", type: "textarea", required: true},
      {key: "lateReason", label: "Late correction explanation", type: "textarea", required: false},
    ],
    validate(values, history) {
      const application=history.find(e=>e.id===values.application)!;
      const reply=history.find(e=>e.id===values.reply)!;
      const submission=history.findLast(e=>e.id===application.id||e.kind==='registration_resubmission'&&e.values.application===application.id)!;
      if(reply.values.submission!==submission.id||reply.values.status!=='Returned for correction'||history.findLast(e=>e.kind==='registration_reply'&&e.values.submission===submission.id)?.id!==reply.id)return 'Choose the outstanding return for the current attempt on this application.';
      if(String(values.submittedOn)<String(reply.values.receivedOn))return 'The date precedes the referenced source.';
      if(reply.values.dueOn&&String(values.submittedOn)>String(reply.values.dueOn)&&!values.lateReason)return 'Explain the late correction filing.';
      if(history.some(e=>e.kind==='registration_resubmission'&&e.values.application===values.application&&String(e.values.reference).normalize('NFKC').trim().toLowerCase()===String(values.reference).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "coverage_start_evidence",
    title: "Review warranty start-condition evidence",
    group: "Warranty",
    requires: ["coverage_record", "installation"],
    fields: [
      {key: "coverage", label: "Section warranty terms", type: "event-reference", required: true, referenceKind: "coverage_record"},
      {key: "installation", label: "Product installation record", type: "event-reference", required: true, referenceKind: "installation"},
      {key: "confirmation", label: "Provider registration confirmation", type: "event-reference", required: false, referenceKind: "registration_reply"},
      {key: "reviewedOn", label: "Start-condition review date", type: "date", required: true, datePolicy: "observed"},
      {key: "trigger", label: "Contractual start condition", type: "choice", required: true, options: ["Installation", "Registration confirmation", "Completion acceptance", "Other documented condition"]},
      {key: "result", label: "Condition evidence", type: "choice", required: true, options: ["Documented", "Outstanding", "Unclear"]},
      {key: "effectiveOn", label: "Evidenced start date", type: "date", required: false, datePolicy: "observed"},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "basis", label: "Start condition and supporting evidence", type: "textarea", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const coverage=history.find(e=>e.id===values.coverage)!;
      const installation=history.find(e=>e.id===values.installation)!;
      if(history.find(e=>e.id===coverage.values.product)?.values.installation!==installation.id)return 'Choose the installation for the product named on these terms.';
      if(values.result==='Documented'&&(!values.effectiveOn||String(values.effectiveOn)>String(values.reviewedOn)))return 'Enter the evidenced start date on or before this review.';
      if(values.result!=='Documented'&&(values.effectiveOn||!values.owner||!values.dueOn))return 'Assign an owner and due date for the outstanding start condition.';
      if(values.trigger==='Installation'&&values.result==='Documented'&&(!installation.values.installedOn||installation.values.installedOn!==values.effectiveOn))return 'Use the documented product installation date.';
      if(values.trigger==='Registration confirmation'&&values.result==='Documented'&&!values.confirmation)return 'Select the provider confirmation for this registration.';
      if(values.confirmation){const reply=history.find(e=>e.id===values.confirmation)!,filing=history.find(e=>e.id===reply.values.submission)!,app=filing.kind==='registration_application'?filing:history.find(e=>e.id===filing.values.application)!;
        if(reply.values.status!=='Confirmed registered'||history.find(e=>e.id===app.values.requirement)?.values.coverage!==coverage.id||String(reply.values.receivedOn)>String(values.reviewedOn))return 'Choose an observed confirmation for this warranty.';}
      if(values.dueOn&&values.reviewedOn&&String(values.dueOn)<String(values.reviewedOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='coverage_start_evidence'&&e.values.coverage===values.coverage&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "exclusion_review",
    title: "Review a potential warranty exclusion",
    group: "Warranty",
    requires: ["coverage_claim"],
    fields: [
      {key: "claim", label: "Section warranty claim", type: "event-reference", required: true, referenceKind: "coverage_claim"},
      {key: "coverage", label: "Section warranty terms", type: "event-reference", required: true, referenceKind: "coverage_record"},
      {key: "reviewedOn", label: "Exclusion review date", type: "date", required: true, datePolicy: "observed"},
      {key: "clause", label: "Warranty clause or page", type: "text", required: true},
      {key: "result", label: "Office assessment", type: "choice", required: true, options: ["Potential exclusion", "No identified exclusion", "Needs clarification", "Provider position documented"]},
      {key: "response", label: "Provider determination resolving the clause", type: "event-reference", required: false, referenceKind: "coverage_response"},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "basis", label: "Observed facts and assessment", type: "textarea", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const claim=history.find(e=>e.id===values.claim)!;
      if(String(values.reviewedOn)<String(claim.values.submittedOn))return 'The date precedes the referenced source.';
      if(claim.values.coverage!==values.coverage)return 'Select the warranty named on this claim.';
      if(['Potential exclusion','Needs clarification'].includes(String(values.result))&&(!values.owner||!values.dueOn))return 'Assign follow-up for a potential or unclear exclusion.';
      if((values.result==='Provider position documented')!==Boolean(values.response))return 'Reference the provider determination when documenting its position.';
      if(values.response){const response=history.find(e=>e.id===values.response)!;if(response.values.claim!==claim.id||!['Accepted','Partially accepted','Denied'].includes(String(response.values.decision))||String(response.values.respondedOn)>String(values.reviewedOn))return 'Choose a formal provider decision for this claim.';}
      if(values.dueOn&&values.reviewedOn&&String(values.dueOn)<String(values.reviewedOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='exclusion_review'&&e.values.claim===values.claim&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "claim_evidence_request",
    title: "Itemize a provider request for claim evidence",
    group: "Warranty",
    requires: ["coverage_claim"],
    fields: [
      {key: "claim", label: "Section warranty claim", type: "event-reference", required: true, referenceKind: "coverage_claim"},
      {key: "response", label: "Related provider evidence request", type: "event-reference", required: false, referenceKind: "coverage_response"},
      {key: "requestedOn", label: "Provider request date", type: "date", required: true, datePolicy: "observed"},
      {key: "item", label: "Requested item or line reference", type: "text", required: true},
      {key: "description", label: "Evidence requested", type: "textarea", required: true},
      {key: "owner", label: "Evidence owner", type: "text", required: true},
      {key: "dueOn", label: "Evidence deadline", type: "date", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
    ],
    validate(values, history) {
      const claim=history.find(e=>e.id===values.claim)!;
      if(String(values.requestedOn)<String(claim.values.submittedOn))return 'The date precedes the referenced source.';
      if(values.dueOn&&values.requestedOn&&String(values.dueOn)<String(values.requestedOn))return 'The due date precedes the recorded activity.';
      if(values.response){const response=history.find(e=>e.id===values.response)!;if(response.values.claim!==claim.id||response.values.decision!=='Evidence requested'||String(values.requestedOn)<String(response.values.respondedOn))return 'Choose the provider evidence request for this claim.';}
      if(history.some(e=>e.kind==='claim_evidence_request'&&e.values.claim===values.claim&&String(e.values.item).normalize('NFKC').trim().toLowerCase()===String(values.item).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "claim_evidence_delivery",
    title: "Record delivery of requested warranty evidence",
    group: "Warranty",
    requires: ["claim_evidence_request"],
    fields: [
      {key: "request", label: "Requested evidence item", type: "event-reference", required: true, referenceKind: "claim_evidence_request"},
      {key: "deliveredOn", label: "Observed delivery date", type: "date", required: true, datePolicy: "observed"},
      {key: "result", label: "Delivery status", type: "choice", required: true, options: ["Partial", "Complete"]},
      {key: "deliveredBy", label: "Person or desk that delivered", type: "text", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "contents", label: "Evidence delivered", type: "textarea", required: true},
      {key: "remaining", label: "Outstanding evidence", type: "textarea", required: false},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const request=history.find(e=>e.id===values.request)!;
      if(String(values.deliveredOn)<String(request.values.requestedOn))return 'The date precedes the referenced source.';
      const prior=history.findLast(e=>e.kind==='claim_evidence_delivery'&&e.values.request===request.id);
      if(prior&&(prior.values.result==='Complete'||String(prior.values.deliveredOn)>String(values.deliveredOn)))return 'This item is complete or has a later delivery.';
      if(values.result==='Partial'&&(!values.remaining||!values.owner||!values.dueOn))return 'Record what remains, its owner and due date.';
      if(values.dueOn&&values.deliveredOn&&String(values.dueOn)<String(values.deliveredOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='claim_evidence_delivery'&&e.values.request===values.request&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "cause_investigation",
    title: "Document a warranty cause investigation",
    group: "Warranty",
    requires: ["coverage_claim", "section_inspection"],
    fields: [
      {key: "claim", label: "Section warranty claim", type: "event-reference", required: true, referenceKind: "coverage_claim"},
      {key: "inspection", label: "Supporting section inspection", type: "event-reference", required: true, referenceKind: "section_inspection"},
      {key: "investigatedOn", label: "Investigation date", type: "date", required: true, datePolicy: "observed"},
      {key: "investigator", label: "Investigator", type: "text", required: true},
      {key: "confidence", label: "Finding status", type: "choice", required: true, options: ["Inconclusive", "Possible cause", "Supported finding"]},
      {key: "observations", label: "Observations and limitations", type: "textarea", required: true},
      {key: "cause", label: "Cause supported by the evidence", type: "textarea", required: false},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
    ],
    validate(values, history) {
      const claim=history.find(e=>e.id===values.claim)!;
      const inspection=history.find(e=>e.id===values.inspection)!;
      if(String(values.investigatedOn)<String(claim.values.submittedOn))return 'The date precedes the referenced source.';
      if(String(values.investigatedOn)<String(inspection.values.inspectedOn))return 'The date precedes the referenced source.';
      if(values.confidence!=='Inconclusive'&&!values.cause)return 'Describe the cause supported or suggested by the investigation.';
      if(values.confidence==='Inconclusive'&&values.cause)return 'Keep unverified causes in the observations and limitations.';
      if(history.some(e=>e.kind==='cause_investigation'&&e.values.claim===values.claim&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "claim_corrective_plan",
    title: "Prepare a corrective plan for a warranty finding",
    group: "Warranty",
    requires: ["cause_investigation"],
    fields: [
      {key: "investigation", label: "Claim investigation", type: "event-reference", required: true, referenceKind: "cause_investigation"},
      {key: "previous", label: "Plan being revised", type: "event-reference", required: false, referenceKind: "claim_corrective_plan"},
      {key: "plannedOn", label: "Plan date", type: "date", required: true, datePolicy: "observed"},
      {key: "owner", label: "Corrective work owner", type: "text", required: true},
      {key: "dueOn", label: "Target completion date", type: "date", required: true},
      {key: "work", label: "Corrective work to perform", type: "textarea", required: true},
      {key: "criteria", label: "Acceptance criteria", type: "textarea", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
    ],
    validate(values, history) {
      const investigation=history.find(e=>e.id===values.investigation)!;
      if(String(values.plannedOn)<String(investigation.values.investigatedOn))return 'The date precedes the referenced source.';
      if(values.dueOn&&values.plannedOn&&String(values.dueOn)<String(values.plannedOn))return 'The due date precedes the recorded activity.';
      if(history.findLast(e=>e.kind==='cause_investigation'&&e.values.claim===investigation.values.claim)?.id!==investigation.id)return 'Choose the current investigation for this claim.';
      const old=history.findLast(e=>e.kind==='claim_corrective_plan'&&history.find(i=>i.id===e.values.investigation)?.values.claim===investigation.values.claim);
      if(old?.id!==values.previous||old&&String(values.plannedOn)<String(old.values.plannedOn))return 'Select the current plan and check the revision date.';
      if(history.some(e=>e.kind==='claim_corrective_plan'&&e.values.investigation===values.investigation&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "claim_work_verification",
    title: "Verify a warranty corrective plan against field work",
    group: "Warranty",
    requires: ["claim_corrective_plan", "repair_verification"],
    fields: [
      {key: "plan", label: "Current warranty corrective plan", type: "event-reference", required: true, referenceKind: "claim_corrective_plan"},
      {key: "verification", label: "Recorded field repair verification", type: "event-reference", required: true, referenceKind: "repair_verification"},
      {key: "reviewedOn", label: "Plan verification date", type: "date", required: true, datePolicy: "observed"},
      {key: "result", label: "Plan criteria", type: "choice", required: true, options: ["Met", "Further work needed", "Unable to verify"]},
      {key: "basis", label: "Criteria checked and field evidence", type: "textarea", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const plan=history.find(e=>e.id===values.plan)!;
      const verification=history.find(e=>e.id===values.verification)!;
      const investigation=history.find(e=>e.id===plan.values.investigation)!,claim=history.find(e=>e.id===investigation.values.claim)!,repair=history.find(e=>e.id===verification.values.repair)!;
      if(history.findLast(e=>e.kind==='claim_corrective_plan'&&history.find(i=>i.id===e.values.investigation)?.values.claim===claim.id)?.id!==plan.id||repair.values.finding!==claim.values.finding)return 'Choose the current plan and a verified repair for this claim’s finding.';
      if(history.findLast(e=>e.kind==='repair_verification'&&e.values.repair===repair.id)?.id!==verification.id)return 'Choose the current field verification for this repair.';
      if(String(values.reviewedOn)<String(plan.values.plannedOn))return 'The date precedes the referenced source.';
      if(String(values.reviewedOn)<String(verification.values.checkedOn))return 'The date precedes the referenced source.';
      if(values.result==='Met'&&verification.values.outcome!=='Verified')return 'The field repair must be verified to mark the plan criteria met.';
      if(values.result!=='Met'&&(!values.owner||!values.dueOn))return 'Assign the outstanding work and follow-up date.';
      if(values.dueOn&&values.reviewedOn&&String(values.dueOn)<String(values.reviewedOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='claim_work_verification'&&e.values.plan===values.plan&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "claim_follow_up",
    title: "Track an observed warranty claim follow-up",
    group: "Warranty",
    requires: ["coverage_claim"],
    fields: [
      {key: "claim", label: "Section warranty claim", type: "event-reference", required: true, referenceKind: "coverage_claim"},
      {key: "contactedOn", label: "Observed contact date", type: "date", required: true, datePolicy: "observed"},
      {key: "contact", label: "Person or provider desk contacted", type: "text", required: true},
      {key: "status", label: "Follow-up status", type: "choice", required: true, options: ["Awaiting provider", "Awaiting site access", "Awaiting office action", "Follow-up complete"]},
      {key: "detail", label: "Contact outcome and next action", type: "textarea", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const claim=history.find(e=>e.id===values.claim)!;
      if(String(values.contactedOn)<String(claim.values.submittedOn))return 'The date precedes the referenced source.';
      const last=history.findLast(e=>e.kind==='claim_follow_up'&&e.values.claim===claim.id);if(last&&String(values.contactedOn)<String(last.values.contactedOn))return 'This contact predates the current follow-up.';
      if(values.status!=='Follow-up complete'&&(!values.owner||!values.dueOn))return 'Assign an owner and date for the next contact.';
      if(values.status==='Follow-up complete'&&values.dueOn)return 'Remove the next contact date when the follow-up is complete.';
      if(values.dueOn&&values.contactedOn&&String(values.dueOn)<String(values.contactedOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='claim_follow_up'&&e.values.claim===values.claim&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "claim_appeal",
    title: "Record an observed appeal of a warranty decision",
    group: "Warranty",
    requires: ["coverage_response"],
    fields: [
      {key: "decision", label: "Challenged provider decision", type: "event-reference", required: true, referenceKind: "coverage_response"},
      {key: "submittedOn", label: "Observed appeal submission date", type: "date", required: true, datePolicy: "observed"},
      {key: "reference", label: "Appeal tracking reference", type: "text", required: true},
      {key: "grounds", label: "Disputed scope and grounds", type: "textarea", required: true},
      {key: "owner", label: "Appeal owner", type: "text", required: true},
      {key: "dueOn", label: "Response follow-up date", type: "date", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
    ],
    validate(values, history) {
      const decision=history.find(e=>e.id===values.decision)!;
      if(String(values.submittedOn)<String(decision.values.respondedOn))return 'The date precedes the referenced source.';
      if(values.dueOn&&values.submittedOn&&String(values.dueOn)<String(values.submittedOn))return 'The due date precedes the recorded activity.';
      if(!['Denied','Partially accepted'].includes(String(decision.values.decision))||history.findLast(e=>e.kind==='coverage_response'&&e.values.claim===decision.values.claim)?.id!==decision.id)return 'Select the current denied or partially accepted response.';
      if(history.some(e=>e.kind==='claim_appeal'&&e.values.decision===decision.id))return 'An appeal is already recorded for this decision.';
    },
  },
  {
    kind: "appeal_update",
    title: "Track the provider’s response to a warranty appeal",
    group: "Warranty",
    requires: ["claim_appeal"],
    fields: [
      {key: "appeal", label: "Observed warranty appeal", type: "event-reference", required: true, referenceKind: "claim_appeal"},
      {key: "receivedOn", label: "Appeal update date", type: "date", required: true, datePolicy: "observed"},
      {key: "status", label: "Appeal update", type: "choice", required: true, options: ["Acknowledged", "Further information requested", "Decision issued", "Withdrawn"]},
      {key: "decision", label: "New formal claim decision", type: "event-reference", required: false, referenceKind: "coverage_response"},
      {key: "detail", label: "Actual update and remaining action", type: "textarea", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const appeal=history.find(e=>e.id===values.appeal)!;
      if(String(values.receivedOn)<String(appeal.values.submittedOn))return 'The date precedes the referenced source.';
      const prior=history.findLast(e=>e.kind==='appeal_update'&&e.values.appeal===appeal.id);if(prior&&(['Decision issued','Withdrawn'].includes(String(prior.values.status))||String(prior.values.receivedOn)>String(values.receivedOn)))return 'The appeal is closed or has a later update.';
      if((values.status==='Decision issued')!==Boolean(values.decision))return 'Select a formal claim decision only when the appeal produced one.';
      if(values.decision){const priorDecision=history.find(e=>e.id===appeal.values.decision)!,decision=history.find(e=>e.id===values.decision)!;
        if(decision.values.claim!==priorDecision.values.claim||decision.revision<=appeal.revision||!['Accepted','Partially accepted','Denied'].includes(String(decision.values.decision))||String(decision.values.respondedOn)<String(appeal.values.submittedOn)||String(decision.values.respondedOn)>String(values.receivedOn)||history.findLast(e=>e.kind==='coverage_response'&&e.values.claim===decision.values.claim)?.id!==decision.id)return 'Choose the current formal response issued for this claim after the appeal.';}
      if(['Acknowledged','Further information requested'].includes(String(values.status))&&(!values.owner||!values.dueOn))return 'Assign follow-up for the outstanding appeal.';
      if(values.dueOn&&values.receivedOn&&String(values.dueOn)<String(values.receivedOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='appeal_update'&&e.values.appeal===values.appeal&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "remedy_verification",
    title: "Verify delivery against the provider’s remedy",
    group: "Warranty",
    requires: ["warranty_remedy"],
    fields: [
      {key: "remedy", label: "Observed remedy receipt", type: "event-reference", required: true, referenceKind: "warranty_remedy"},
      {key: "verifiedOn", label: "Remedy verification date", type: "date", required: true, datePolicy: "observed"},
      {key: "result", label: "Receipt verification", type: "choice", required: true, options: ["Fulfilled", "Outstanding", "Disputed"]},
      {key: "reviewer", label: "Verifier", type: "text", required: true},
      {key: "detail", label: "Delivery compared with provider commitment", type: "textarea", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const remedy=history.find(e=>e.id===values.remedy)!;
      if(String(values.verifiedOn)<String(remedy.values.receivedOn))return 'The date precedes the referenced source.';
      const decision=history.find(e=>e.id===remedy.values.decision)!;
      if(!['Accepted','Partially accepted'].includes(String(decision.values.decision))||history.findLast(e=>e.kind==='coverage_response'&&e.values.claim===decision.values.claim)?.id!==decision.id)return 'Verify a received remedy against the current provider decision.';
      const prior=history.findLast(e=>e.kind==='remedy_verification'&&e.values.remedy===remedy.id);if(prior&&String(values.verifiedOn)<String(prior.values.verifiedOn))return 'This verification predates the current receipt review.';
      if(values.result!=='Fulfilled'&&(!values.owner||!values.dueOn))return 'Record the owner and due date for the outstanding remedy.';
      if(values.dueOn&&values.verifiedOn&&String(values.dueOn)<String(values.verifiedOn))return 'The due date precedes the recorded activity.';
      if(history.some(e=>e.kind==='remedy_verification'&&e.values.remedy===values.remedy&&String(e.values.source).normalize('NFKC').trim().toLowerCase()===String(values.source).normalize('NFKC').trim().toLowerCase()))return 'This reference is already recorded for that source.';
    },
  },
  {
    kind: "claim_closeout",
    title: "Close or reopen a documented warranty claim",
    group: "Warranty",
    requires: ["coverage_claim"],
    fields: [
      {key: "claim", label: "Section warranty claim", type: "event-reference", required: true, referenceKind: "coverage_claim"},
      {key: "previous", label: "Previous closeout or reopening", type: "event-reference", required: false, referenceKind: "claim_closeout"},
      {key: "decision", label: "Current provider determination", type: "event-reference", required: false, referenceKind: "coverage_response"},
      {key: "recordedOn", label: "Closeout or reopening date", type: "date", required: true, datePolicy: "observed"},
      {key: "state", label: "Claim file action", type: "choice", required: true, options: ["Close", "Reopen"]},
      {key: "reviewer", label: "Office reviewer", type: "text", required: true},
      {key: "reason", label: "Outcome or reason for reopening", type: "textarea", required: true},
      {key: "source", label: "Document or correspondence reference", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: false},
      {key: "dueOn", label: "Follow-up due date", type: "date", required: false},
    ],
    validate(values, history) {
      const claim=history.find(e=>e.id===values.claim)!;
      if(String(values.recordedOn)<String(claim.values.submittedOn))return 'The date precedes the referenced source.';
      const prior=history.findLast(e=>e.kind==='claim_closeout'&&e.values.claim===claim.id);
      if(prior?.id!==values.previous||prior&&String(values.recordedOn)<String(prior.values.recordedOn))return 'Select the current file decision and verify its date.';
      if(values.state==='Reopen'){if(prior?.values.state!=='Close'||!values.owner||!values.dueOn||values.decision||String(values.dueOn)<String(values.recordedOn))return 'Reopen a closed file with an owner and a new follow-up date.';return;}
      if(prior?.values.state==='Close'||!values.decision)return 'Choose an open claim and its current formal determination.';
      const decision=history.find(e=>e.id===values.decision)!;
      if(decision.values.claim!==claim.id||!['Accepted','Partially accepted','Denied'].includes(String(decision.values.decision))||history.findLast(e=>e.kind==='coverage_response'&&e.values.claim===claim.id)?.id!==decision.id||String(values.recordedOn)<String(decision.values.respondedOn))return 'Choose the current formal determination for this claim.';
      const pending=claimClosureProblem(history,claim.id,decision,String(values.recordedOn));if(pending)return pending;
    },
  },
];
