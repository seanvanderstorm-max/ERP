import type {ServiceForm} from './forms.js';

export const repairsForms:ServiceForm[] = [
  {
    kind: "scope",
    title: "Proposed repair scope",
    fields: [
      {key: "area", label: "Repair area", type: "text", required: true},
      {key: "work", label: "Proposed work", type: "textarea", required: true},
      {key: "targetOn", label: "Target completion date", type: "date", required: true},
      {key: "preparedBy", label: "Prepared by", type: "text", required: true},
    ],
  },
  {
    kind: "authorization",
    title: "Customer authorization record",
    requires: ["scope"],
    fields: [
      {key: "scope", label: "Proposed scope", type: "event-reference", required: true, referenceKind: "scope"},
      {key: "decision", label: "Customer decision", type: "choice", required: true, options: ["Authorized", "Declined", "Requested changes"]},
      {key: "decidedOn", label: "Decision date", type: "date", required: true, datePolicy: "observed"},
      {key: "contact", label: "Decision contact", type: "text", required: true},
      {key: "source", label: "Authorization reference", type: "text", required: true},
    ],
  },
  {
    kind: "material",
    title: "Repair material request",
    fields: [
      {key: "material", label: "Requested material", type: "text", required: true},
      {key: "quantity", label: "Quantity requested", type: "integer", required: true, min: 1, max: 1000000},
      {key: "unit", label: "Unit of measure", type: "choice", required: true, options: ["Each", "Bundle", "Roll", "Linear foot", "Box", "Gallon"]},
      {key: "neededOn", label: "Needed by", type: "date", required: true},
      {key: "detail", label: "Specification", type: "textarea", required: true},
    ],
  },
  {
    kind: "pickup",
    title: "Service material pickup",
    requires: ["material"],
    fields: [
      {key: "request", label: "Material request", type: "event-reference", required: true, referenceKind: "material"},
      {key: "quantity", label: "Quantity picked up", type: "integer", required: true, min: 1, max: 1000000},
      {key: "receivedOn", label: "Pickup date", type: "date", required: true, datePolicy: "observed"},
      {key: "source", label: "Pickup receipt or reference", type: "text", required: true},
      {key: "receivedBy", label: "Received by", type: "text", required: true},
    ],
    validate(values, history) {
      const request = history.find(e => e.id === values.request)!;
      const collected = history.filter(e => e.kind === 'pickup' && e.values.request === request.id).reduce((sum, e) => sum + Number(e.values.quantity), 0);
      if (collected + Number(values.quantity) > Number(request.values.quantity)) return 'Pickup exceeds the remaining quantity on this request.';
    },
    summarize(values, history) {
      const request = history.find(e => e.id === values.request)!;
      const prior = history.filter(e => e.kind === 'pickup' && e.values.request === request.id).reduce((sum, e) => sum + Number(e.values.quantity), 0);
      const remaining = Number(request.values.quantity) - prior - Number(values.quantity);
      return remaining + ' remaining (' + request.values.unit + ')';
    },
  },
  {
    kind: "partner",
    title: "Trade partner coordination",
    fields: [
      {key: "trade", label: "Partner trade", type: "text", required: true},
      {key: "company", label: "Trade partner", type: "text", required: true},
      {key: "contact", label: "Responsible contact", type: "text", required: true},
      {key: "visitOn", label: "Target trade visit", type: "date", required: true},
      {key: "work", label: "Work requested", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.visitOn) < String(history[0]!.values.reportedOn)) return 'Schedule the visit on or after the reported service call.';
    },
  },
  {
    kind: "weather_hold",
    title: "Weather hold",
    fields: [
      {key: "reason", label: "Weather condition", type: "choice", required: true, options: ["Rain", "High wind", "Lightning", "Ice", "Heat", "Other"]},
      {key: "startedOn", label: "Hold start date", type: "date", required: true, datePolicy: "observed"},
      {key: "checkOn", label: "Next weather check", type: "date", required: true},
      {key: "impact", label: "Affected work or visit", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.startedOn) < String(history[0]!.values.reportedOn)) return 'The recorded date cannot precede this service call.';
      if (values.checkOn && String(values.checkOn) < String(values.startedOn)) return 'The next weather check must be on or after the hold.';
      if (history.some(e => e.kind === 'weather_hold' && !history.some(r => r.kind === 'weather_release' && r.values.hold === e.id))) return 'Release the current weather hold before recording another.';
    },
  },
  {
    kind: "weather_release",
    title: "Resume after a weather hold",
    requires: ["weather_hold"],
    fields: [
      {key: "hold", label: "Weather hold", type: "event-reference", required: true, referenceKind: "weather_hold"},
      {key: "releasedOn", label: "Release date", type: "date", required: true, datePolicy: "observed"},
      {key: "visitOn", label: "Revised visit date", type: "date", required: true},
      {key: "confirmedBy", label: "Release confirmed by", type: "text", required: true},
      {key: "reason", label: "Reason for resuming", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (values.visitOn && String(values.visitOn) < String(values.releasedOn)) return 'The revised visit must be on or after the release.';
      const source = history.find(e => e.id === values.hold)!;
      if (String(values.releasedOn) < String(source.values.startedOn)) return 'Use a date on or after the referenced entry.';
      if (history.some(e => e.kind === 'weather_release' && e.values.hold === values.hold)) return 'This weather hold has already been released.';
    },
  },
  {
    kind: "repair",
    title: "Completed repair record",
    fields: [
      {key: "completedOn", label: "Repair completion date", type: "date", required: true, datePolicy: "observed"},
      {key: "technician", label: "Completing technician", type: "text", required: true},
      {key: "area", label: "Repaired area", type: "text", required: true},
      {key: "performed", label: "Completed work", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.completedOn) < String(history[0]!.values.reportedOn)) return 'The recorded date cannot precede this service call.';
    },
  },
  {
    kind: "quality",
    title: "Repair quality check",
    requires: ["repair"],
    fields: [
      {key: "repair", label: "Completed repair", type: "event-reference", required: true, referenceKind: "repair"},
      {key: "checkedOn", label: "Quality check date", type: "date", required: true, datePolicy: "observed"},
      {key: "method", label: "Verification method", type: "text", required: true},
      {key: "outcome", label: "Quality result", type: "choice", required: true, options: ["Passed", "Corrective work needed", "Unable to verify"]},
      {key: "findings", label: "Verification findings", type: "textarea", required: true},
    ],
    validate(values, history) {
      const source = history.find(e => e.id === values.repair)!;
      if (String(values.checkedOn) < String(source.values.completedOn)) return 'Use a date on or after the referenced entry.';
    },
  },
  {
    kind: "correction",
    title: "Corrective work",
    requires: ["quality"],
    fields: [
      {key: "quality", label: "Quality issue", type: "event-reference", required: true, referenceKind: "quality"},
      {key: "owner", label: "Responsible technician", type: "text", required: true},
      {key: "correctedOn", label: "Correction date", type: "date", required: true, datePolicy: "observed"},
      {key: "work", label: "Corrective work performed", type: "textarea", required: true},
    ],
    validate(values, history) {
      const source = history.find(e => e.id === values.quality)!;
      if (String(values.correctedOn) < String(source.values.checkedOn)) return 'Use a date on or after the referenced entry.';
      if (source.values.outcome === 'Passed') return 'Choose a quality check with an unresolved issue.';
      if (history.some(e => e.kind === 'correction' && e.values.quality === values.quality)) return 'Corrective work has already been recorded against this check.';
    },
  },
  {
    kind: "walkthrough",
    title: "Homeowner walkthrough",
    fields: [
      {key: "walkedOn", label: "Walkthrough date", type: "date", required: true, datePolicy: "observed"},
      {key: "attendee", label: "Homeowner or representative", type: "text", required: true},
      {key: "result", label: "Walkthrough result", type: "choice", required: true, options: ["Accepted", "Open items", "Owner unavailable"]},
      {key: "notes", label: "Observations and outstanding items", type: "textarea", required: true},
    ],
  },
];
