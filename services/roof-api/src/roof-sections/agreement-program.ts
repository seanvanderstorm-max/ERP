import {agreementTerm,entry,latest,openBooking,related,sameText,termCovers} from './agreement-scope.js';
import {allowanceBalance} from './allowance-balance.js';
import type {SectionForm} from './forms.js';

export const agreementProgramActions:SectionForm[] = [
  {
    kind: "agreement_asset",
    title: "Identify an asset covered by the service agreement",
    group: "Agreement coverage",
    requires: ["agreement_start"],
    fields: [
      {key: "version", label: "Authorized agreement version", type: "event-reference", required: true, referenceKinds: ["agreement_start", "agreement_change", "agreement_renew"]},
      {key: "assetTag", label: "Asset or component identifier", type: "text", required: true},
      {key: "location", label: "Location on this section", type: "text", required: true},
      {key: "product", label: "Installed product", type: "event-reference", required: false, referenceKind: "installed_product"},
      {key: "effectiveOn", label: "Coverage effective date", type: "date", required: true},
      {key: "covered", label: "Included component and work", type: "textarea", required: true},
      {key: "exclusions", label: "Exclusions and limits", type: "textarea", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
    ],
    validate(values, history) {
      const version=entry(history,values.version);
      if(agreementTerm(history,version).end||!termCovers(history,version,values.effectiveOn))return 'Choose a coverage date within the selected active agreement version.';
      if(sameText(values.covered,values.exclusions))return 'Describe distinct coverage and exclusions.';
      if(related(history,'agreement_asset','version',values.version).some(e=>sameText(e.values.assetTag,values.assetTag)))return 'This asset identifier is already on this agreement version.';
    },
  },
  {
    kind: "service_allowance",
    title: "Set an included service allowance",
    group: "Agreement coverage",
    requires: ["agreement_asset"],
    fields: [
      {key: "asset", label: "Covered asset", type: "event-reference", required: true, referenceKind: "agreement_asset"},
      {key: "code", label: "Allowance identifier", type: "text", required: true},
      {key: "unit", label: "Service unit", type: "choice", required: true, options: ["Inspection", "Cleaning", "Service visit", "Labor hour", "Item serviced"]},
      {key: "units", label: "Included whole units", type: "integer", required: true, min: 1, max: 1000000},
      {key: "fromOn", label: "Allowance starts", type: "date", required: true},
      {key: "throughOn", label: "Allowance ends", type: "date", required: true},
      {key: "scope", label: "Eligible work", type: "textarea", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
    ],
    validate(values, history) {
      const asset=entry(history,values.asset);
      const version=entry(history,asset.values.version);
      if(agreementTerm(history,version).end||String(values.fromOn)<String(asset.values.effectiveOn)||String(values.throughOn)<String(values.fromOn)||!termCovers(history,version,values.fromOn)||!termCovers(history,version,values.throughOn))return 'Both allowance dates must fall inside the asset coverage and authorized version.';
      if(related(history,'service_allowance','asset',asset.id).some(e=>sameText(e.values.code,values.code)&&String(e.values.fromOn)<=String(values.throughOn)&&String(values.fromOn)<=String(e.values.throughOn)))return 'This allowance identifier already covers part of that period.';
    },
    summarize(values) {
      return values.code+' · '+values.units+' of '+values.units+' units remaining ('+values.unit+').';
    },
  },
  {
    kind: "allowance_use",
    title: "Apply completed service to an allowance",
    group: "Agreement coverage",
    requires: ["service_allowance", "visit_done"],
    fields: [
      {key: "allowance", label: "Service allowance", type: "event-reference", required: true, referenceKind: "service_allowance"},
      {key: "completion", label: "Completed maintenance visit", type: "event-reference", required: true, referenceKind: "visit_done"},
      {key: "units", label: "Units consumed", type: "integer", required: true, min: 1, max: 1000000},
      {key: "workRef", label: "Completed work line reference", type: "text", required: true},
      {key: "work", label: "Covered work performed", type: "textarea", required: true},
      {key: "partialBasis", label: "Evidence of completed units on a partial visit", type: "text", required: false},
    ],
    validate(values, history) {
      const allowance=entry(history,values.allowance);
      const completion=entry(history,values.completion);
      const asset=entry(history,allowance.values.asset),visit=entry(history,completion.values.visit),version=entry(history,asset.values.version),on=completion.values.completedOn;
      if(visit.values.version!==version.id||!termCovers(history,version,on)||String(on)<String(allowance.values.fromOn)||String(on)>String(allowance.values.throughOn))return 'Choose a completed visit within the authorized allowance period and version.';
      if(completion.values.result==='Partial completion'&&(['Inspection','Service visit'].includes(String(allowance.values.unit))||!values.partialBasis))return 'For partial visits select completed cleaning, labor or item units and identify the source that confirms their count.';
      if(completion.values.result!=='Partial completion'&&values.partialBasis)return 'Partial-work evidence applies only to partially completed visits.';
      const reversed=new Set(history.filter(e=>e.kind==='allowance_restore').map(e=>e.values.use));
      const active=history.filter(e=>e.kind==='allowance_use'&&!reversed.has(e.id));
      if(active.some(e=>e.values.completion===completion.id&&sameText(e.values.workRef,values.workRef)))return 'This visit work line already uses an allowance.';
      if(Number(values.units)>allowanceBalance(history,allowance.id).remaining)return 'The applied units exceed the remaining allowance.';
    },
    summarize(values, history) {
      const balance=allowanceBalance(history,values.allowance);
      return balance.code+' · '+(balance.remaining-Number(values.units))+' of '+balance.authorized+' units remaining ('+balance.unit+').';
    },
  },
  {
    kind: "allowance_restore",
    title: "Restore units from an incorrect allowance use",
    group: "Agreement coverage",
    requires: ["allowance_use"],
    fields: [
      {key: "use", label: "Incorrect allowance use", type: "event-reference", required: true, referenceKind: "allowance_use"},
      {key: "correctedOn", label: "Correction date", type: "date", required: true, datePolicy: "observed"},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
      {key: "reason", label: "Reason for restoring units", type: "textarea", required: true},
    ],
    validate(values, history) {
      const use=entry(history,values.use);
      const completion=entry(history,use.values.completion);
      if(String(values.correctedOn)<String(completion.values.completedOn))return 'Correction cannot precede completed service.';
      if(latest(history,'allowance_restore','use',values.use))return 'The units from this use have already been restored.';
    },
    summarize(values, history) {
      const balance=allowanceBalance(history,values.use),use=entry(history,values.use);
      return balance.code+' · '+(balance.remaining+Number(use.values.units))+' of '+balance.authorized+' units remaining ('+balance.unit+').';
    },
  },
  {
    kind: "billing_milestone",
    title: "Plan agreement billing evidence",
    group: "Agreement milestones",
    requires: ["agreement_start"],
    fields: [
      {key: "version", label: "Authorized agreement version", type: "event-reference", required: true, referenceKinds: ["agreement_start", "agreement_change", "agreement_renew"]},
      {key: "code", label: "Milestone or installment identifier", type: "text", required: true},
      {key: "previous", label: "Earlier milestone plan being replaced", type: "event-reference", required: false, referenceKind: "billing_milestone"},
      {key: "trigger", label: "Evidence trigger", type: "choice", required: true, options: ["Calendar date", "Completed visit"]},
      {key: "visit", label: "Visit required for this milestone", type: "event-reference", required: false, referenceKind: "visit_due"},
      {key: "dueOn", label: "Evidence due", type: "date", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
    ],
    validate(values, history) {
      const version=entry(history,values.version);
      if(agreementTerm(history,version).end||!termCovers(history,version,values.dueOn))return 'Choose a milestone date covered by this active agreement version.';
      if((values.trigger==='Completed visit')!==Boolean(values.visit))return 'Select an agreement visit only for a completed-visit milestone.';
      if(values.visit&&entry(history,values.visit).values.version!==version.id)return 'Choose a visit governed by this agreement version.';
      const planned=related(history,'billing_milestone','version',version.id).filter(e=>sameText(e.values.code,values.code));
      if((planned.at(-1)?.id??null)!==(values.previous??null))return 'Reference the most recent plan to replace an existing installment on this version.';
      if(values.previous&&(latest(history,'milestone_evidence','milestone',values.previous)||planned.some(e=>sameText(e.values.source,values.source))))return 'Replan only an undelivered milestone with fresh supporting evidence.';
    },
  },
  {
    kind: "milestone_evidence",
    title: "Record delivery of agreement billing evidence",
    group: "Agreement milestones",
    requires: ["billing_milestone"],
    fields: [
      {key: "milestone", label: "Planned billing milestone", type: "event-reference", required: true, referenceKind: "billing_milestone"},
      {key: "completion", label: "Visit completion evidence", type: "event-reference", required: false, referenceKind: "visit_done"},
      {key: "deliveredOn", label: "Evidence delivery date", type: "date", required: true, datePolicy: "observed"},
      {key: "replyOn", label: "Controller follow-up due", type: "date", required: true},
      {key: "recipient", label: "Receiving controller or desk", type: "text", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
      {key: "basis", label: "Evidence supplied", type: "textarea", required: true},
    ],
    validate(values, history) {
      const milestone=entry(history,values.milestone);
      const version=entry(history,milestone.values.version);
      if(latest(history,'billing_milestone','previous',milestone.id))return 'Use the current replacement plan for this installment.';
      const prior=latest(history,'milestone_evidence','milestone',milestone.id);if(!prior&&(agreementTerm(history,version).end||!termCovers(history,version,milestone.values.dueOn)))return 'This unsubmitted milestone is no longer on an active authorized version.';
      if((milestone.values.trigger==='Completed visit')!==Boolean(values.completion))return 'Supply visit completion evidence exactly when the milestone requires it.';
      if(values.completion){const done=entry(history,values.completion);if(done.values.visit!==milestone.values.visit||done.values.result!=='Completed as scoped'||String(values.deliveredOn)<String(done.values.completedOn))return 'Use the full completion of the required visit before delivering evidence.';}
      if(String(values.deliveredOn)<String(milestone.values.dueOn)||String(values.replyOn)<String(values.deliveredOn))return 'Evidence and its follow-up must be dated on or after the milestone and delivery.';
      if(prior){const answer=latest(history,'milestone_receipt','delivery',prior.id);if(answer?.values.outcome!=='Returned'||String(values.deliveredOn)<String(answer.values.receivedOn))return 'Only a returned evidence delivery can be corrected, on or after the return.';}
      if(related(history,'milestone_evidence','milestone',values.milestone).some(e=>sameText(e.values.source,values.source)))return 'Choose a fresh evidence reference for a new delivery.';
    },
  },
  {
    kind: "milestone_receipt",
    title: "Record the controller’s response to milestone evidence",
    group: "Agreement milestones",
    requires: ["milestone_evidence"],
    fields: [
      {key: "delivery", label: "Delivered billing evidence", type: "event-reference", required: true, referenceKind: "milestone_evidence"},
      {key: "receivedOn", label: "Controller response date", type: "date", required: true, datePolicy: "observed"},
      {key: "outcome", label: "Controller response", type: "choice", required: true, options: ["Accepted", "Returned", "Closed without billing"]},
      {key: "controller", label: "Controller giving the response", type: "text", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
      {key: "findings", label: "Response and findings", type: "textarea", required: true},
      {key: "owner", label: "Correction owner", type: "text", required: false},
      {key: "followUpOn", label: "Correction due", type: "date", required: false},
    ],
    validate(values, history) {
      const delivery=entry(history,values.delivery);
      if(String(values.receivedOn)<String(delivery.values.deliveredOn))return 'A response cannot precede the evidence delivery.';
      if(values.outcome==='Returned'&&(!values.owner||!values.followUpOn||String(values.followUpOn)<String(values.receivedOn)))return 'Assign a correction owner and follow-up date on or after the return.';
      if(values.outcome!=='Returned'&&(values.owner||values.followUpOn))return 'Only a returned delivery has an outstanding correction.';
      const previous=latest(history,'milestone_receipt','delivery',delivery.id);if(latest(history,'milestone_evidence','milestone',delivery.values.milestone)?.id!==delivery.id)return 'Respond to the latest evidence delivery.';
      if(previous&&(previous.values.outcome!=='Returned'||values.outcome!=='Closed without billing'||String(values.receivedOn)<String(previous.values.receivedOn)||sameText(values.source,previous.values.source)))return 'This delivery already has a response. A returned packet may be closed with a subsequent documented controller decision.';
    },
  },
  {
    kind: "renewal_notice",
    title: "Assign the renewal notice deadline",
    group: "Renewal follow-up",
    requires: ["agreement_start"],
    fields: [
      {key: "version", label: "Authorized agreement version", type: "event-reference", required: true, referenceKinds: ["agreement_start", "agreement_change", "agreement_renew"]},
      {key: "noticeOn", label: "Renewal contact due", type: "date", required: true},
      {key: "contact", label: "Authorized renewal contact", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: true},
      {key: "method", label: "Required notice channel", type: "choice", required: true, options: ["Email", "Telephone", "Letter", "Customer portal", "In person"]},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
    ],
    validate(values, history) {
      const version=entry(history,values.version);
      const term=agreementTerm(history,version);
      if(term.end||term.versions.at(-1)?.id!==version.id)return 'An ended or superseded agreement version cannot start a new renewal contact.';
      if(!termCovers(history,version,values.noticeOn))return 'Set the notice date inside the authorized term.';
      if(latest(history,'renewal_notice','version',values.version))return 'This agreement version already has a renewal notice assignment.';
    },
  },
  {
    kind: "renewal_contact",
    title: "Record renewal outreach and the response deadline",
    group: "Renewal follow-up",
    requires: ["renewal_notice"],
    fields: [
      {key: "notice", label: "Renewal notice assignment", type: "event-reference", required: true, referenceKind: "renewal_notice"},
      {key: "contactedOn", label: "Contact attempt date", type: "date", required: true, datePolicy: "observed"},
      {key: "outcome", label: "Contact outcome", type: "choice", required: true, options: ["Notice delivered", "Reached representative", "Left message"]},
      {key: "contact", label: "Contacted person or office", type: "text", required: true},
      {key: "replyOn", label: "Next response due", type: "date", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
    ],
    validate(values, history) {
      const notice=entry(history,values.notice);
      const version=entry(history,notice.values.version);
      const term=agreementTerm(history,version);
      if(term.end||term.versions.at(-1)?.id!==version.id)return 'An ended or superseded agreement version cannot start a new renewal contact.';
      if(String(values.contactedOn)<String(version.values.authorizedOn)||String(values.replyOn)<String(values.contactedOn))return 'Use a contact date after authorization and a response deadline on or after contact.';
      const prior=latest(history,'renewal_contact','notice',notice.id);if(prior){const decision=latest(history,'renewal_intent','contact',prior.id);if(decision&&decision.values.outcome!=='Requests changes')return 'This renewal cycle already has a customer decision.';if(String(values.contactedOn)<String(decision?.values.decidedOn??prior.values.contactedOn))return 'Follow-up contact cannot precede its previous contact or response.';}
      if(related(history,'renewal_contact','notice',values.notice).some(e=>sameText(e.values.source,values.source)))return 'This contact evidence has already been logged.';
    },
  },
  {
    kind: "renewal_intent",
    title: "Record the customer’s renewal decision",
    group: "Renewal follow-up",
    requires: ["renewal_contact"],
    fields: [
      {key: "contact", label: "Current renewal contact", type: "event-reference", required: true, referenceKind: "renewal_contact"},
      {key: "decidedOn", label: "Customer response date", type: "date", required: true, datePolicy: "observed"},
      {key: "outcome", label: "Customer decision", type: "choice", required: true, options: ["Wants renewal", "Declines renewal", "Requests changes"]},
      {key: "representative", label: "Customer representative", type: "text", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
      {key: "response", label: "Customer response", type: "textarea", required: true},
      {key: "owner", label: "Next action owner", type: "text", required: false},
      {key: "followUpOn", label: "Next action due", type: "date", required: false},
    ],
    validate(values, history) {
      const contact=entry(history,values.contact);
      const notice=entry(history,contact.values.notice),version=entry(history,notice.values.version);
      const term=agreementTerm(history,version);
      if(term.end||term.versions.at(-1)?.id!==version.id)return 'An ended or superseded agreement version cannot start a new renewal contact.';
      if(latest(history,'renewal_contact','notice',notice.id)?.id!==contact.id)return 'Record the customer response against the latest contact.';
      if(String(values.decidedOn)<String(contact.values.contactedOn))return 'The decision cannot precede the contact.';
      if(values.outcome==='Declines renewal'?(values.owner||values.followUpOn):(!values.owner||!values.followUpOn||String(values.followUpOn)<String(values.decidedOn)))return 'A renewal or change request needs an owner and next due date. Leave them empty for a decline.';
      if(latest(history,'renewal_intent','contact',values.contact))return 'This contact already has a customer response.';
    },
  },
  {
    kind: "visit_access_plan",
    title: "Prepare site access for a booked visit",
    group: "Visit preparation",
    requires: ["visit_due"],
    fields: [
      {key: "booking", label: "Current scheduled or rebooked visit", type: "event-reference", required: true, referenceKinds: ["visit_due", "visit_rebook"]},
      {key: "preparedOn", label: "Access plan prepared", type: "date", required: true, datePolicy: "observed"},
      {key: "contact", label: "Site representative", type: "text", required: true},
      {key: "entryPoint", label: "Roof access point", type: "text", required: true},
      {key: "window", label: "Arrival window", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: true},
      {key: "instructions", label: "Access coordination instructions", type: "textarea", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
    ],
    validate(values, history) {
      const booking=entry(history,values.booking);
      const visit=booking.kind==='visit_due'?booking:entry(history,booking.values.visit);
      if(openBooking(history,visit)?.id!==booking.id)return 'Use the current booking for an open authorized visit.';
      const version=entry(history,visit.values.version);if(String(values.preparedOn)<String(version.values.authorizedOn)||String(values.preparedOn)>String(booking.values.dueOn))return 'Date the plan between authorization and the booked visit.';
      const previous=latest(history,'visit_access_plan','booking',booking.id);if(previous&&String(values.preparedOn)<String(previous.values.preparedOn))return 'The revised access plan must follow the earlier plan.';
      if(related(history,'visit_access_plan','booking',values.booking).some(e=>sameText(e.values.source,values.source)))return 'This access-plan evidence has already been recorded.';
    },
  },
  {
    kind: "visit_access_reply",
    title: "Record site access confirmation or denial",
    group: "Visit preparation",
    requires: ["visit_access_plan"],
    fields: [
      {key: "plan", label: "Access plan", type: "event-reference", required: true, referenceKind: "visit_access_plan"},
      {key: "repliedOn", label: "Site response date", type: "date", required: true, datePolicy: "observed"},
      {key: "outcome", label: "Site response", type: "choice", required: true, options: ["Confirmed", "Denied"]},
      {key: "contact", label: "Responding site representative", type: "text", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
      {key: "detail", label: "Site response or restrictions", type: "textarea", required: true},
      {key: "followUpOn", label: "Coordination due for denied access", type: "date", required: false},
    ],
    validate(values, history) {
      const plan=entry(history,values.plan);
      const booking=entry(history,plan.values.booking),visit=booking.kind==='visit_due'?booking:entry(history,booking.values.visit);
      if(openBooking(history,visit)?.id!==booking.id||latest(history,'visit_access_plan','booking',booking.id)?.id!==plan.id)return 'Choose the latest access plan for the current booking.';
      const previous=latest(history,'visit_access_reply','plan',plan.id);if(String(values.repliedOn)<String(previous?.values.repliedOn??plan.values.preparedOn)||String(values.repliedOn)>String(booking.values.dueOn))return 'Use a response date between the latest plan or response and the booked visit.';
      if(values.outcome==='Denied'?(!values.followUpOn||String(values.followUpOn)<String(values.repliedOn)):Boolean(values.followUpOn))return 'Supply a follow-up on or after the response only for denied access.';
      if(related(history,'visit_access_reply','plan',values.plan).some(e=>sameText(e.values.source,values.source)))return 'This site response evidence has already been recorded.';
    },
  },
  {
    kind: "visit_exception",
    title: "Assign a visit preparation exception",
    group: "Visit preparation",
    requires: ["visit_due"],
    fields: [
      {key: "visit", label: "Scheduled agreement visit", type: "event-reference", required: true, referenceKind: "visit_due"},
      {key: "openedOn", label: "Issue observed on", type: "date", required: true, datePolicy: "observed"},
      {key: "category", label: "Issue type", type: "choice", required: true, options: ["Site restriction", "Equipment", "Weather", "Crew availability", "Other"]},
      {key: "reference", label: "Issue reference", type: "text", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: true},
      {key: "dueOn", label: "Resolution due", type: "date", required: true},
      {key: "problem", label: "Issue to resolve", type: "textarea", required: true},
    ],
    validate(values, history) {
      const visit=entry(history,values.visit);
      if(!openBooking(history,visit))return 'Choose an outstanding authorized visit.';
      if(String(values.openedOn)<String(entry(history,visit.values.version).values.authorizedOn)||String(values.dueOn)<String(values.openedOn))return 'Date the issue after authorization and set a resolution date on or after opening.';
      if(related(history,'visit_exception','visit',values.visit).some(e=>sameText(e.values.reference,values.reference)))return 'This exception reference is already on the visit.';
    },
  },
  {
    kind: "visit_exception_resolution",
    title: "Resolve a visit preparation exception",
    group: "Visit preparation",
    requires: ["visit_exception"],
    fields: [
      {key: "exception", label: "Visit preparation exception", type: "event-reference", required: true, referenceKind: "visit_exception"},
      {key: "resolvedOn", label: "Resolution date", type: "date", required: true, datePolicy: "observed"},
      {key: "outcome", label: "Resolution", type: "choice", required: true, options: ["Issue cleared", "Alternative approved", "Visit closed without further action"]},
      {key: "reviewer", label: "Person confirming resolution", type: "text", required: true},
      {key: "authorizedBy", label: "Alternative authorized by", type: "text", required: false},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
      {key: "resolution", label: "Resolution or alternative arrangement", type: "textarea", required: true},
    ],
    validate(values, history) {
      const issue=entry(history,values.exception);
      if(String(values.resolvedOn)<String(issue.values.openedOn))return 'An exception cannot be resolved before it was opened.';
      if((values.outcome==='Alternative approved')!==Boolean(values.authorizedBy))return 'Identify the authorizing person only when an alternative was approved.';
      if(values.outcome==='Visit closed without further action'){const visit=entry(history,issue.values.visit),closed=history.find(e=>['visit_done','visit_missed'].includes(e.kind)&&e.values.visit===visit.id);if(!closed||String(values.resolvedOn)<String(closed.values.completedOn??closed.values.decidedOn))return 'Record the actual completed or missed visit and its date before closing the issue without further action.';}
      if(latest(history,'visit_exception_resolution','exception',values.exception))return 'This exception already has a resolution.';
    },
  },
  {
    kind: "visit_readiness",
    title: "Record service manager visit readiness",
    group: "Visit preparation",
    requires: ["visit_access_reply"],
    fields: [
      {key: "confirmation", label: "Current confirmed access response", type: "event-reference", required: true, referenceKind: "visit_access_reply"},
      {key: "reviewedOn", label: "Readiness review date", type: "date", required: true, datePolicy: "observed"},
      {key: "manager", label: "Service manager", type: "text", required: true},
      {key: "crew", label: "Assigned crew or technician", type: "text", required: true},
      {key: "source", label: "Supporting document reference", type: "text", required: true},
      {key: "brief", label: "Crew instructions and work reviewed", type: "textarea", required: true},
    ],
    validate(values, history) {
      const reply=entry(history,values.confirmation);
      const plan=entry(history,reply.values.plan),booking=entry(history,plan.values.booking),visit=booking.kind==='visit_due'?booking:entry(history,booking.values.visit);
      if(openBooking(history,visit)?.id!==booking.id||latest(history,'visit_access_plan','booking',booking.id)?.id!==plan.id||latest(history,'visit_access_reply','plan',plan.id)?.id!==reply.id||reply.values.outcome!=='Confirmed')return 'Select the current affirmative site response for this booking.';
      if(String(values.reviewedOn)<String(reply.values.repliedOn)||String(values.reviewedOn)>String(booking.values.dueOn))return 'Confirm readiness on or after site approval and by the visit date.';
      const resolutions=related(history,'visit_exception','visit',visit.id).map(e=>latest(history,'visit_exception_resolution','exception',e.id));
      if(resolutions.some(e=>!e||String(e.values.resolvedOn)>String(values.reviewedOn)))return 'Resolve all visit exceptions before confirming readiness.';
      const previous=latest(history,'visit_readiness','confirmation',reply.id);if(previous&&resolutions.every(e=>e!.revision<previous.revision))return 'This booking already has a current readiness review.';
    },
  },
];
