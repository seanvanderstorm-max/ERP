import type {SectionForm} from './forms.js';

export const visitsActions:SectionForm[] = [
  {
    kind: "visit_due",
    title: "Schedule an agreement visit",
    group: "Agreement visits",
    requires: ["agreement_start"],
    fields: [
      {key: "version", label: "Authorized agreement version", type: "event-reference", required: true, referenceKinds: ["agreement_start", "agreement_change", "agreement_renew"]},
      {key: "dueOn", label: "Visit due date", type: "date", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: true},
      {key: "scope", label: "Covered visit scope", type: "textarea", required: true},
    ],
    validate(values, history) {
      const version = history.find(e => e.id === values.version)!;
      const agreement = version.values.agreement;
      if (history.some(e => e.kind === 'agreement_end' && e.values.agreement === agreement)) return 'This agreement has ended.';
      const versions = history.filter(e => e.values.agreement === agreement && ['agreement_start','agreement_change','agreement_renew'].includes(e.kind));
      const getTerms = (event:typeof version) => event.kind === 'agreement_start' ? history.find(e => e.id === agreement)!.values : event.values;
      const selected = versions.findLast(e => String(getTerms(e).startsOn) <= String(values.dueOn));
      if (selected?.id !== version.id || String(values.dueOn) > String(getTerms(version).endsOn) || String(values.dueOn) < String(version.values.authorizedOn)) return 'Select the authorized version that covers this visit date.';
      const same = history.filter(v => v.kind === 'visit_due' && history.find(e => e.id === v.values.version)?.values.agreement === agreement && String(v.values.scope).trim().toLowerCase() === String(values.scope).trim().toLowerCase());
      if (same.some(v => {
        const ended = history.some(e => ['visit_done','visit_missed'].includes(e.kind) && e.values.visit === v.id);
        const date = history.findLast(e => e.kind === 'visit_rebook' && e.values.visit === v.id)?.values.dueOn ?? v.values.dueOn;
        return !ended && date === values.dueOn;
      })) return 'The agreement already has an open visit with the same scope on that date.';
      if (history.some(e => e.kind === 'visit_due' && e.values.version === values.version && e.values.dueOn === values.dueOn && String(e.values.scope).toLowerCase() === String(values.scope).toLowerCase())) return 'This obligation has already been scheduled for that date.';
    },
  },
  {
    kind: "visit_rebook",
    title: "Reschedule an outstanding agreement visit",
    group: "Agreement visits",
    requires: ["visit_due"],
    fields: [
      {key: "visit", label: "Originally scheduled obligation", type: "event-reference", required: true, referenceKind: "visit_due"},
      {key: "dueOn", label: "Revised visit date", type: "date", required: true},
      {key: "confirmedBy", label: "Confirmed by", type: "text", required: true},
      {key: "reason", label: "Reason for the date change", type: "textarea", required: true},
    ],
    validate(values, history) {
      const visit = history.find(e => e.id === values.visit)!;
      if (history.some(e => ['visit_done','visit_missed'].includes(e.kind) && e.values.visit === values.visit)) return 'This visit already has a final disposition.';
      const latestDate = history.findLast(e => e.kind === 'visit_rebook' && e.values.visit === values.visit)?.values.dueOn ?? visit.values.dueOn;
      if (latestDate === values.dueOn) return 'Choose a date different from the current visit date.';
      const version = history.find(e => e.id === visit.values.version)!;
      const terms = version.kind === 'agreement_start' ? history.find(e => e.id === version.values.agreement)!.values : version.values;
      if (String(values.dueOn) < String(terms.startsOn) || String(values.dueOn) > String(terms.endsOn) || String(values.dueOn) < String(version.values.authorizedOn)) return 'The revised visit must fall within its authorized term.';
      const next = history.findLast(e => ['agreement_change','agreement_renew'].includes(e.kind) && e.values.agreement === version.values.agreement && e.revision > version.revision && String(e.values.startsOn) <= String(values.dueOn));
      const same = history.filter(v => v.kind === 'visit_due' && v.id !== visit.id && history.find(e => e.id === v.values.version)?.values.agreement === version.values.agreement && String(v.values.scope).trim().toLowerCase() === String(visit.values.scope).trim().toLowerCase());
      if (same.some(v => {
        const ended = history.some(e => ['visit_done','visit_missed'].includes(e.kind) && e.values.visit === v.id);
        const date = history.findLast(e => e.kind === 'visit_rebook' && e.values.visit === v.id)?.values.dueOn ?? v.values.dueOn;
        return !ended && date === values.dueOn;
      })) return 'The agreement already has an open visit with the same scope on that date.';
      if (next) return 'The revised date falls under a newer version. Close this obligation and schedule the new one under that version.';
    },
  },
  {
    kind: "visit_done",
    title: "Complete a maintenance visit against its obligation",
    group: "Agreement visits",
    requires: ["visit_due", "service_link"],
    fields: [
      {key: "visit", label: "Originally scheduled obligation", type: "event-reference", required: true, referenceKind: "visit_due"},
      {key: "service", label: "Linked service ticket", type: "event-reference", required: true, referenceKind: "service_link"},
      {key: "completedOn", label: "Actual visit date", type: "date", required: true, datePolicy: "observed"},
      {key: "technician", label: "Technician", type: "text", required: true},
      {key: "result", label: "Work outcome", type: "choice", required: true, options: ["Completed as scoped", "Partial completion"]},
      {key: "work", label: "Completed work", type: "textarea", required: true},
      {key: "remaining", label: "Outstanding work", type: "textarea", required: false},
    ],
    validate(values, history) {
      const visit = history.find(e => e.id === values.visit)!;
      if (history.some(e => ['visit_done','visit_missed'].includes(e.kind) && e.values.visit === values.visit)) return 'This visit already has a final disposition.';
      const version = history.find(e => e.id === visit.values.version)!;
      const terms = version.kind === 'agreement_start' ? history.find(e => e.id === version.values.agreement)!.values : version.values;
      if (String(values.completedOn) < String(terms.startsOn) || String(values.completedOn) < String(version.values.authorizedOn)) return 'The completed visit cannot predate its authorized term.';
      if (values.result === 'Partial completion' && !values.remaining) return 'Describe the portion still outstanding.';
    },
  },
  {
    kind: "visit_missed",
    title: "Close a missed or declined maintenance visit",
    group: "Agreement visits",
    requires: ["visit_due"],
    fields: [
      {key: "visit", label: "Originally scheduled obligation", type: "event-reference", required: true, referenceKind: "visit_due"},
      {key: "decidedOn", label: "Outcome date", type: "date", required: true, datePolicy: "observed"},
      {key: "outcome", label: "Visit disposition", type: "choice", required: true, options: ["No access", "Missed appointment", "Customer declined", "Replaced under new terms"]},
      {key: "owner", label: "Responsible office contact", type: "text", required: true},
      {key: "reason", label: "Reason and next customer contact", type: "textarea", required: true},
    ],
    validate(values, history) {
      const visit = history.find(e => e.id === values.visit)!;
      if (history.some(e => ['visit_done','visit_missed'].includes(e.kind) && e.values.visit === values.visit)) return 'This visit already has a final disposition.';
      const latestDate = history.findLast(e => e.kind === 'visit_rebook' && e.values.visit === values.visit)?.values.dueOn ?? visit.values.dueOn;
      if (['No access','Missed appointment'].includes(String(values.outcome)) && String(values.decidedOn) < String(latestDate)) return 'The latest scheduled date has not occurred.';
    },
  },
  {
    kind: "visit_followup",
    title: "Assign a follow-up for an incomplete or missed visit",
    group: "Agreement visits",
    requires: ["visit_due"],
    fields: [
      {key: "outcome", label: "Unresolved visit outcome", type: "event-reference", required: true, referenceKinds: ["visit_done", "visit_missed"]},
      {key: "owner", label: "Follow-up owner", type: "text", required: true},
      {key: "dueOn", label: "Follow-up due", type: "date", required: true},
      {key: "action", label: "Required follow-up", type: "textarea", required: true},
    ],
    validate(values, history) {
      const outcome = history.find(e => e.id === values.outcome)!;
      if (outcome.kind === 'visit_done' && outcome.values.result !== 'Partial completion') return 'Choose a missed or partially completed visit.';
      if (String(values.dueOn) < String(outcome.values.completedOn ?? outcome.values.decidedOn)) return 'Follow-up cannot precede the visit outcome.';
      if (history.some(e => e.kind === 'visit_followup' && e.values.outcome === values.outcome)) return 'This outcome already has a follow-up assignment.';
    },
  },
  {
    kind: "followup_close",
    title: "Resolve maintenance follow-up work",
    group: "Agreement visits",
    requires: ["visit_followup"],
    fields: [
      {key: "followup", label: "Outstanding follow-up", type: "event-reference", required: true, referenceKind: "visit_followup"},
      {key: "closedOn", label: "Resolution date", type: "date", required: true, datePolicy: "observed"},
      {key: "resolution", label: "Resolution", type: "choice", required: true, options: ["Work completed", "Customer declined further work"]},
      {key: "reviewedBy", label: "Reviewed by", type: "text", required: true},
      {key: "evidence", label: "Completion or customer-decision reference", type: "textarea", required: true},
    ],
    validate(values, history) {
      const followup = history.find(e => e.id === values.followup)!;
      const outcome = history.find(e => e.id === followup.values.outcome)!;
      if (String(values.closedOn) < String(outcome.values.completedOn ?? outcome.values.decidedOn)) return 'Resolution cannot precede the originating visit outcome.';
      if (history.some(e => e.kind === 'followup_close' && e.values.followup === values.followup)) return 'This follow-up already has a recorded resolution.';
    },
  },
];
