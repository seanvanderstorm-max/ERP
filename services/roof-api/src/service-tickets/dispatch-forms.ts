import type {ServiceForm} from './forms.js';

export const dispatchForms:ServiceForm[] = [
  {
    kind: "triage",
    title: "Service triage",
    fields: [
      {key: "category", label: "Service category", type: "choice", required: true, options: ["Repair", "Leak investigation", "Maintenance", "Warranty"]},
      {key: "priority", label: "Response priority", type: "choice", required: true, options: ["Routine", "Urgent"]},
      {key: "assessment", label: "Triage assessment", type: "textarea", required: true},
      {key: "reviewedOn", label: "Triage date", type: "date", required: true, datePolicy: "observed"},
    ],
    validate(values, history) {
      if (String(values.reviewedOn) < String(history[0]!.values.reportedOn)) return 'The recorded date cannot precede this service call.';
    },
  },
  {
    kind: "assignment",
    title: "Technician assignment",
    fields: [
      {key: "technician", label: "Assigned technician", type: "text", required: true},
      {key: "trade", label: "Assigned trade", type: "choice", required: true, options: ["Service crew", "Roofing technician", "Sheet metal", "Specialist"]},
      {key: "assignedOn", label: "Assignment date", type: "date", required: true, datePolicy: "observed"},
      {key: "brief", label: "Assignment instructions", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.assignedOn) < String(history[0]!.values.reportedOn)) return 'The recorded date cannot precede this service call.';
      const previous = history.findLast(e => e.kind === 'assignment');
      if (previous && previous.values.technician === values.technician && previous.values.trade === values.trade && previous.values.brief === values.brief) return 'This technician already has this assignment.';
    },
  },
  {
    kind: "callback",
    title: "Customer callback",
    fields: [
      {key: "contact", label: "Person contacted", type: "text", required: true},
      {key: "outcome", label: "Call outcome", type: "choice", required: true, options: ["Reached customer", "Left voicemail", "No answer", "Wrong number"]},
      {key: "calledOn", label: "Call date", type: "date", required: true, datePolicy: "observed"},
      {key: "followUpOn", label: "Next callback date", type: "date", required: false},
      {key: "note", label: "Call notes", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.calledOn) < String(history[0]!.values.reportedOn)) return 'The recorded date cannot precede this service call.';
      if (values.followUpOn && String(values.followUpOn) < String(values.calledOn)) return 'The next callback must be on or after the call date.';
      if (['Left voicemail', 'No answer', 'Wrong number'].includes(String(values.outcome)) && !values.followUpOn) return 'Set a follow-up for an unsuccessful contact attempt.';
    },
  },
  {
    kind: "appointment",
    title: "Book a service visit",
    fields: [
      {key: "visitOn", label: "Visit date", type: "date", required: true},
      {key: "window", label: "Arrival window", type: "choice", required: true, options: ["Morning", "Afternoon", "All day"]},
      {key: "contact", label: "Confirming contact", type: "text", required: true},
      {key: "instructions", label: "Visit purpose", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.visitOn) < String(history[0]!.values.reportedOn)) return 'Schedule the visit on or after the reported service call.';
    },
  },
  {
    kind: "rebook",
    title: "Rebook a service visit",
    requires: ["appointment"],
    fields: [
      {key: "previousVisit", label: "Prior appointment", type: "event-reference", required: true, referenceKinds: ["appointment", "rebook"]},
      {key: "visitOn", label: "Replacement visit date", type: "date", required: true},
      {key: "window", label: "Replacement arrival window", type: "choice", required: true, options: ["Morning", "Afternoon", "All day"]},
      {key: "contact", label: "Confirming contact", type: "text", required: true},
      {key: "reason", label: "Reason for rebooking", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.visitOn) < String(history[0]!.values.reportedOn)) return 'Schedule the visit on or after the reported service call.';
      const previous = history.find(e => e.id === values.previousVisit)!;
      if (history.some(e => e.kind === 'rebook' && e.values.previousVisit === previous.id)) return 'This appointment has already been replaced. Select its current booking.';
      if (previous.values.visitOn === values.visitOn && previous.values.window === values.window) return 'Change the date or arrival window to rebook a visit.';
    },
  },
];
