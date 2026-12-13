import type {SectionForm} from './forms.js';

export const warrantyActions:SectionForm[] = [
  {
    kind: "coverage_record",
    title: "Record section warranty terms",
    group: "Warranty",
    requires: ["installed_product"],
    fields: [
      {key: "product", label: "Installed product", type: "event-reference", required: true, referenceKind: "installed_product"},
      {key: "coverageType", label: "Coverage type", type: "choice", required: true, options: ["Manufacturer product", "Workmanship", "System warranty"]},
      {key: "provider", label: "Warranty provider", type: "text", required: true},
      {key: "reference", label: "Warranty document reference", type: "text", required: true},
      {key: "startsOn", label: "Reported coverage starts", type: "date", required: true},
      {key: "endsOn", label: "Reported coverage ends", type: "date", required: true},
      {key: "exclusions", label: "Recorded exclusions or unknown", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (values.endsOn && values.startsOn && String(values.endsOn) < String(values.startsOn)) return "Coverage ends before it starts.";
      if (history.some(e => e.kind === 'coverage_record' && e.values.product === values.product && String(e.values.provider).toLowerCase() === String(values.provider).toLowerCase() && String(e.values.reference).toLowerCase() === String(values.reference).toLowerCase())) return 'This warranty reference is already recorded for that product.';
    },
  },
  {
    kind: "coverage_claim",
    title: "Record a section warranty claim",
    group: "Warranty",
    requires: ["coverage_record", "section_finding"],
    fields: [
      {key: "coverage", label: "Warranty record", type: "event-reference", required: true, referenceKind: "coverage_record"},
      {key: "finding", label: "Observed condition", type: "event-reference", required: true, referenceKind: "section_finding"},
      {key: "reference", label: "Claim reference", type: "text", required: true},
      {key: "submittedOn", label: "Observed submission date", type: "date", required: true, datePolicy: "observed"},
      {key: "reportedBy", label: "Submitted by", type: "text", required: true},
      {key: "evidence", label: "Evidence or claim packet reference", type: "textarea", required: true},
    ],
    validate(values, history) {
      const finding = history.find(e => e.id === values.finding)!;
      const inspection = history.find(e => e.id === finding.values.inspection)!;
      if (String(values.submittedOn) < String(inspection.values.inspectedOn)) return "The submission cannot precede the observed condition.";
      if (history.some(e => e.kind === 'coverage_claim' && e.values.coverage === values.coverage && String(e.values.reference).toLowerCase() === String(values.reference).toLowerCase())) return 'The claim reference is already recorded for this warranty.';
    },
  },
  {
    kind: "coverage_response",
    title: "Record the warranty provider’s response",
    group: "Warranty",
    requires: ["coverage_claim"],
    fields: [
      {key: "claim", label: "Warranty claim", type: "event-reference", required: true, referenceKind: "coverage_claim"},
      {key: "respondedOn", label: "Provider response date", type: "date", required: true, datePolicy: "observed"},
      {key: "decision", label: "Provider decision", type: "choice", required: true, options: ["Evidence requested", "Accepted", "Partially accepted", "Denied", "Under review"]},
      {key: "source", label: "Provider response reference", type: "text", required: true},
      {key: "decisionDetail", label: "Provider wording and extent accepted", type: "textarea", required: true},
      {key: "owner", label: "Office follow-up owner", type: "text", required: false},
      {key: "dueOn", label: "Response due", type: "date", required: false},
    ],
    validate(values, history) {
      const claim = history.find(e => e.id === values.claim)!;
      if (String(values.respondedOn) < String(claim.values.submittedOn)) return "Provider response cannot precede claim submission.";
      if (values.decision === 'Evidence requested' && (!values.owner || !values.dueOn)) return 'Record an owner and due date for requested evidence.';
      if (history.some(e => e.kind === 'coverage_response' && e.values.claim === values.claim && String(e.values.respondedOn) > String(values.respondedOn))) return 'The decision date precedes a more recent recorded response.';
      if (values.dueOn && values.respondedOn && String(values.dueOn) < String(values.respondedOn)) return "Response due date cannot precede the provider\u2019s request.";
    },
  },
  {
    kind: "warranty_remedy",
    title: "Reconcile an observed warranty remedy",
    group: "Warranty",
    requires: ["coverage_response"],
    fields: [
      {key: "decision", label: "Provider decision", type: "event-reference", required: true, referenceKind: "coverage_response"},
      {key: "remedy", label: "Remedy received", type: "choice", required: true, options: ["Replacement material", "Provider field service", "Supplier credit document"]},
      {key: "receivedOn", label: "Date received", type: "date", required: true, datePolicy: "observed"},
      {key: "reference", label: "Delivery, service or credit reference", type: "text", required: true},
      {key: "detail", label: "Received item or service and outstanding balance", type: "textarea", required: true},
    ],
    validate(values, history) {
      const decision = history.find(e => e.id === values.decision)!;
      if (!['Accepted','Partially accepted'].includes(String(decision.values.decision))) return 'Select a provider decision that authorized a remedy.';
      const latest = history.findLast(e => e.kind === 'coverage_response' && e.values.claim === decision.values.claim);
      if (latest?.id !== decision.id) return 'Select the current response for this claim.';
      if (String(values.receivedOn) < String(decision.values.respondedOn)) return "Receipt cannot precede the provider decision.";
      if (history.some(e => e.kind === 'warranty_remedy' && e.values.decision === values.decision && String(e.values.reference).toLowerCase() === String(values.reference).toLowerCase())) return 'This remedy reference has already been recorded.';
    },
  },
];
