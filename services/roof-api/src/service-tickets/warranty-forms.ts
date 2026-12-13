import type {ServiceForm} from './forms.js';

export const warrantyForms:ServiceForm[] = [
  {
    kind: "warranty",
    title: "Warranty registration",
    fields: [
      {key: "provider", label: "Warranty provider", type: "text", required: true},
      {key: "reference", label: "Registration reference", type: "text", required: true},
      {key: "coverageStart", label: "Reported coverage start", type: "date", required: true},
      {key: "coverageEnd", label: "Reported coverage end", type: "date", required: true},
      {key: "description", label: "Covered product or work", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (values.coverageEnd && String(values.coverageEnd) < String(values.coverageStart)) return 'Coverage end must be on or after the reported start.';
      if (history.some(e => e.kind === 'warranty' && String(e.values.provider).toLowerCase() === String(values.provider).toLowerCase() && String(e.values.reference).toLowerCase() === String(values.reference).toLowerCase())) return 'This provider registration is already on the ticket.';
    },
  },
  {
    kind: "manufacturer_claim",
    title: "Manufacturer claim",
    requires: ["warranty"],
    fields: [
      {key: "registration", label: "Warranty registration", type: "event-reference", required: true, referenceKind: "warranty"},
      {key: "reference", label: "Manufacturer claim reference", type: "text", required: true},
      {key: "submittedOn", label: "Date submitted", type: "date", required: true, datePolicy: "observed"},
      {key: "issue", label: "Reported defect", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (history.some(e => e.kind === 'manufacturer_claim' && e.values.registration === values.registration && String(e.values.reference).toLowerCase() === String(values.reference).toLowerCase())) return 'This claim reference is already on the selected registration.';
    },
  },
  {
    kind: "manufacturer_response",
    title: "Manufacturer response",
    requires: ["manufacturer_claim"],
    fields: [
      {key: "claim", label: "Manufacturer claim", type: "event-reference", required: true, referenceKind: "manufacturer_claim"},
      {key: "decision", label: "Manufacturer decision", type: "choice", required: true, options: ["Additional information requested", "Approved", "Denied", "Under review"]},
      {key: "decidedOn", label: "Response date", type: "date", required: true, datePolicy: "observed"},
      {key: "source", label: "Decision reference", type: "text", required: true},
      {key: "nextAction", label: "Office next action", type: "textarea", required: true},
    ],
    validate(values, history) {
      const source = history.find(e => e.id === values.claim)!;
      if (String(values.decidedOn) < String(source.values.submittedOn)) return 'Use a date on or after the referenced entry.';
    },
  },
  {
    kind: "return_visit",
    title: "Return service visit",
    requires: ["repair"],
    fields: [
      {key: "repair", label: "Earlier completed repair", type: "event-reference", required: true, referenceKind: "repair"},
      {key: "reportedOn", label: "Callback report date", type: "date", required: true, datePolicy: "observed"},
      {key: "issue", label: "Recurring issue", type: "textarea", required: true},
      {key: "visitOn", label: "Return visit date", type: "date", required: true},
      {key: "owner", label: "Visit owner", type: "text", required: true},
    ],
    validate(values, history) {
      if (values.visitOn && String(values.visitOn) < String(values.reportedOn)) return 'The return visit must be on or after the callback report.';
      const source = history.find(e => e.id === values.repair)!;
      if (String(values.reportedOn) < String(source.values.completedOn)) return 'Use a date on or after the referenced entry.';
    },
  },
  {
    kind: "maintenance",
    title: "Maintenance follow-up",
    fields: [
      {key: "dueOn", label: "Maintenance visit date", type: "date", required: true},
      {key: "contact", label: "Responsible contact", type: "text", required: true},
      {key: "frequency", label: "Planned interval", type: "choice", required: true, options: ["One time", "Quarterly", "Semiannual", "Annual"]},
      {key: "work", label: "Maintenance scope", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.dueOn) < String(history[0]!.values.reportedOn)) return 'Schedule the visit on or after the reported service call.';
    },
  },
];
