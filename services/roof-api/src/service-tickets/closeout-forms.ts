import type {ServiceForm} from './forms.js';

export const closeoutForms:ServiceForm[] = [
  {
    kind: "close",
    title: "Service ticket closeout",
    fromStatus: "open",
    toStatus: "closed",
    fields: [
      {key: "closedOn", label: "Closeout date", type: "date", required: true, datePolicy: "observed"},
      {key: "disposition", label: "Closure disposition", type: "choice", required: true, options: ["Repair completed", "Customer declined", "Referred to another provider", "Duplicate inquiry"]},
      {key: "reviewedBy", label: "Closeout reviewer", type: "text", required: true},
      {key: "summary", label: "Closeout summary", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.closedOn) < String(history[0]!.values.reportedOn)) return 'The recorded date cannot precede this service call.';
      const reopened = history.findLast(e => e.kind === 'reopen');
      if (reopened && String(values.closedOn) < String(reopened.values.reopenedOn)) return 'Closeout cannot precede the most recent reopening.';
      if (history.some(e => e.kind === 'weather_hold' && !history.some(r => r.kind === 'weather_release' && r.values.hold === e.id))) return 'Release the active weather hold before closing this ticket.';
      if (values.disposition === 'Repair completed' && !history.some(e => e.kind === 'repair')) return 'Record the completed repair before closing with this disposition.';
      if (values.disposition === 'Repair completed' && history.some(e => e.kind === 'quality' && e.values.outcome !== 'Passed' && !history.some(r => (r.kind === 'correction' && r.values.quality === e.id) || (r.kind === 'quality' && r.revision > e.revision && r.values.repair === e.values.repair && r.values.outcome === 'Passed')))) return 'Resolve the outstanding repair quality findings before closing as completed.';
      if (values.disposition === 'Repair completed' && history.some(e => (e.kind === 'repair' && String(e.values.completedOn) > String(values.closedOn)) || (e.kind === 'correction' && String(e.values.correctedOn) > String(values.closedOn)))) return 'Closeout cannot precede the repair or its corrective work.';
    },
  },
  {
    kind: "reopen",
    title: "Reopen a service ticket",
    requires: ["close"],
    fromStatus: "closed",
    toStatus: "open",
    fields: [
      {key: "reason", label: "Reason for reopening", type: "textarea", required: true},
      {key: "reportedBy", label: "Issue reported by", type: "text", required: true},
      {key: "reopenedOn", label: "Reopen date", type: "date", required: true, datePolicy: "observed"},
      {key: "followUpOn", label: "New follow-up date", type: "date", required: true},
    ],
    validate(values, history) {
      if (String(values.reopenedOn) < String(history[0]!.values.reportedOn)) return 'The recorded date cannot precede this service call.';
      if (values.followUpOn && String(values.followUpOn) < String(values.reopenedOn)) return 'Follow-up must be on or after reopening.';
      const lastClose = history.findLast(e => e.kind === 'close');
      if (!lastClose || String(values.reopenedOn) < String(lastClose.values.closedOn)) return 'Reopening must be on or after the latest closeout.';
    },
  },
];
