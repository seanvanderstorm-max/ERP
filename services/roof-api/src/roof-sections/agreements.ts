import type {SectionForm} from './forms.js';

export const agreementsActions:SectionForm[] = [
  {
    kind: "agreement_draft",
    title: "Draft a section maintenance agreement",
    group: "Maintenance agreements",
    fields: [
      {key: "reference", label: "Agreement number", type: "text", required: true},
      {key: "contact", label: "Customer or property representative", type: "text", required: true},
      {key: "startsOn", label: "Term start", type: "date", required: true},
      {key: "endsOn", label: "Term end", type: "date", required: true},
      {key: "frequencyDays", label: "Days between scheduled inspections", type: "integer", required: true, min: 1, max: 1825},
      {key: "included", label: "Included work", type: "textarea", required: true},
      {key: "excluded", label: "Excluded work", type: "textarea", required: true},
      {key: "billingReference", label: "Billing schedule or external reference", type: "text", required: true},
      {key: "renewalTerms", label: "Renewal and escalation terms", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (values.endsOn && values.startsOn && String(values.endsOn) < String(values.startsOn)) return "The end of the agreement must be on or after its start.";
      if (String(values.included).trim().toLowerCase() === String(values.excluded).trim().toLowerCase()) return 'Describe included work and exclusions separately.';
      if (history.some(e => e.kind === 'agreement_draft' && String(e.values.reference).toLowerCase() === String(values.reference).toLowerCase())) return 'That agreement number is already registered on this section.';
    },
  },
  {
    kind: "agreement_start",
    title: "Activate an authorized maintenance agreement",
    group: "Maintenance agreements",
    requires: ["agreement_draft"],
    fields: [
      {key: "agreement", label: "Section maintenance agreement", type: "event-reference", required: true, referenceKind: "agreement_draft"},
      {key: "authorizedOn", label: "Authorization date", type: "date", required: true, datePolicy: "observed"},
      {key: "authorizedBy", label: "Authorized by", type: "text", required: true},
      {key: "source", label: "Signed agreement reference", type: "text", required: true},
    ],
    validate(values, history) {
      const draft = history.find(e => e.id === values.agreement)!;
      if (String(values.authorizedOn) > String(draft.values.endsOn)) return 'The selected draft term had ended on the authorization date.';
      if (history.some(e => e.kind === 'agreement_start' && e.values.agreement === values.agreement)) return 'This agreement has already been activated.';
    },
  },
  {
    kind: "agreement_change",
    title: "Amend maintenance terms with a new authorized version",
    group: "Maintenance agreements",
    requires: ["agreement_start"],
    fields: [
      {key: "agreement", label: "Section maintenance agreement", type: "event-reference", required: true, referenceKind: "agreement_draft"},
      {key: "startsOn", label: "Term start", type: "date", required: true},
      {key: "endsOn", label: "Term end", type: "date", required: true},
      {key: "frequencyDays", label: "Days between scheduled inspections", type: "integer", required: true, min: 1, max: 1825},
      {key: "included", label: "Included work", type: "textarea", required: true},
      {key: "excluded", label: "Excluded work", type: "textarea", required: true},
      {key: "billingReference", label: "Billing schedule or external reference", type: "text", required: true},
      {key: "authorizedOn", label: "Amendment authorization date", type: "date", required: true, datePolicy: "observed"},
      {key: "authorizedBy", label: "Authorized by", type: "text", required: true},
      {key: "source", label: "Signed amendment reference", type: "text", required: true},
      {key: "reason", label: "Reason for changed terms", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (values.endsOn && values.startsOn && String(values.endsOn) < String(values.startsOn)) return "The end of the agreement must be on or after its start.";
      if (String(values.included).trim().toLowerCase() === String(values.excluded).trim().toLowerCase()) return 'Describe included work and exclusions separately.';
      const latest = history.findLast(e => e.values.agreement === values.agreement && ['agreement_start','agreement_change','agreement_renew','agreement_end'].includes(e.kind));
      if (!latest || latest.kind === 'agreement_end') return 'Choose an active agreement to amend.';
      const terms = latest.kind === 'agreement_start' ? history.find(e => e.id === latest.values.agreement)!.values : latest.values;
      if (String(values.startsOn) < String(terms.startsOn) || String(values.startsOn) > String(terms.endsOn)) return 'Amendment must take effect inside the current term.';
      if (String(values.authorizedOn) > String(values.startsOn)) return 'Choose an effective date on or after the amendment authorization.';
      if (String(values.authorizedOn) < String(latest.values.authorizedOn)) return 'The amendment authorization cannot precede the previous authorization.';
      const visits = history.filter(e => e.kind === 'visit_due' && history.find(x => x.id === e.values.version)?.values.agreement === values.agreement);
      for (const visit of visits) {
        const done = history.find(e => e.kind === 'visit_done' && e.values.visit === visit.id);
        if (done && String(done.values.completedOn) >= String(values.startsOn)) return 'Choose an effective date after visits already completed under the prior terms.';
        const missed = history.some(e => e.kind === 'visit_missed' && e.values.visit === visit.id);
        const due = history.findLast(e => e.kind === 'visit_rebook' && e.values.visit === visit.id)?.values.dueOn ?? visit.values.dueOn;
        if (!done && !missed && String(due) >= String(values.startsOn)) return 'Resolve or rebook the outstanding visit before changing its terms.';
      }
      if (history.some(e => e.kind === 'agreement_change' && e.values.agreement === values.agreement && String(e.values.source).toLowerCase() === String(values.source).toLowerCase())) return 'That amendment source is already recorded.';
    },
  },
  {
    kind: "agreement_renew",
    title: "Renew a section maintenance agreement",
    group: "Maintenance agreements",
    requires: ["agreement_start"],
    fields: [
      {key: "agreement", label: "Section maintenance agreement", type: "event-reference", required: true, referenceKind: "agreement_draft"},
      {key: "startsOn", label: "Term start", type: "date", required: true},
      {key: "endsOn", label: "Term end", type: "date", required: true},
      {key: "frequencyDays", label: "Days between scheduled inspections", type: "integer", required: true, min: 1, max: 1825},
      {key: "included", label: "Included work", type: "textarea", required: true},
      {key: "excluded", label: "Excluded work", type: "textarea", required: true},
      {key: "billingReference", label: "Billing schedule or external reference", type: "text", required: true},
      {key: "authorizedOn", label: "Renewal authorization date", type: "date", required: true, datePolicy: "observed"},
      {key: "authorizedBy", label: "Authorized by", type: "text", required: true},
      {key: "source", label: "Signed renewal reference", type: "text", required: true},
    ],
    validate(values, history) {
      if (values.endsOn && values.startsOn && String(values.endsOn) < String(values.startsOn)) return "The end of the agreement must be on or after its start.";
      if (String(values.included).trim().toLowerCase() === String(values.excluded).trim().toLowerCase()) return 'Describe included work and exclusions separately.';
      const latest = history.findLast(e => e.values.agreement === values.agreement && ['agreement_start','agreement_change','agreement_renew','agreement_end'].includes(e.kind));
      if (!latest || latest.kind === 'agreement_end') return 'Choose an authorized agreement to renew.';
      const terms = latest.kind === 'agreement_start' ? history.find(e => e.id === latest.values.agreement)!.values : latest.values;
      if (String(values.startsOn) <= String(terms.endsOn)) return 'Renewal must begin after the previous term ends.';
      if (String(values.authorizedOn) < String(latest.values.authorizedOn)) return 'The renewal authorization cannot precede the previous authorization.';
      if (String(values.authorizedOn) > String(values.startsOn)) return 'Choose a term start on or after the renewal authorization.';
    },
  },
  {
    kind: "agreement_end",
    title: "End a section maintenance agreement",
    group: "Maintenance agreements",
    requires: ["agreement_start"],
    fields: [
      {key: "agreement", label: "Section maintenance agreement", type: "event-reference", required: true, referenceKind: "agreement_draft"},
      {key: "endedOn", label: "Termination date", type: "date", required: true, datePolicy: "observed"},
      {key: "reason", label: "Ending disposition", type: "choice", required: true, options: ["Expired without renewal", "Customer cancellation", "Mutual termination"]},
      {key: "source", label: "Decision reference", type: "text", required: true},
      {key: "detail", label: "Outstanding responsibilities and handoff", type: "textarea", required: true},
    ],
    validate(values, history) {
      const latest = history.findLast(e => e.values.agreement === values.agreement && ['agreement_start','agreement_change','agreement_renew','agreement_end'].includes(e.kind));
      if (!latest || latest.kind === 'agreement_end') return 'Select an active agreement.';
      const terms = latest.kind === 'agreement_start' ? history.find(e => e.id === latest.values.agreement)!.values : latest.values;
      const draft = history.find(e => e.id === values.agreement)!;
      const start = history.find(e => e.kind === 'agreement_start' && e.values.agreement === values.agreement)!;
      if (String(values.endedOn) < String(draft.values.startsOn) || String(values.endedOn) < String(start.values.authorizedOn)) return 'Termination cannot precede the original authorized term.';
      if (String(values.endedOn) < String(latest.values.authorizedOn)) return 'Termination cannot precede the latest agreed authorization.';
      const completed = history.filter(e => e.kind === 'visit_done' && String(e.values.completedOn) > String(values.endedOn));
      if (completed.some(done => { const visit = history.find(e => e.id === done.values.visit); return history.find(e => e.id === visit?.values.version)?.values.agreement === values.agreement; })) return 'Termination cannot precede a completed agreement visit.';
      if (values.reason === 'Expired without renewal' && String(values.endedOn) < String(terms.endsOn)) return 'The latest agreed term has not reached its expiry date.';
      const visits = history.filter(e => e.kind === 'visit_due' && (history.find(x => x.id === e.values.version)?.values.agreement === values.agreement));
      const open = visits.some(v => !history.some(e => ['visit_done','visit_missed'].includes(e.kind) && e.values.visit === v.id));
      if (open) return "Resolve the scheduled visits before ending the agreement.";
    },
  },
];
