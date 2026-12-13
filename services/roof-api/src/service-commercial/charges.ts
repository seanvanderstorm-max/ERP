import {normalizeRef,pricedAmount,reversed,source} from './cost-math.js';
import {authorityRoot,chargeKinds,currentAcceptance,currentTerms,lineProblem,liveConsent,scopeLines,sumCents,tmProblem} from './billing-rules.js';
import type {CommercialForm} from './forms.js';

export const chargesForms:CommercialForm[] = [
  {
    kind: "billing_terms",
    title: "Record authorized scope and service billing limit",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["authorization"],
    fields: [
      {key: "authorization", label: "Customer scope authorization", type: "event-reference", required: true, referenceKind: "authorization"},
      {key: "method", label: "Billing method", type: "choice", required: true, options: ["Time and materials", "Fixed repair", "Service agreement included", "Warranty", "Goodwill"]},
      {key: "limitCents", label: "Approved charge limit", type: "integer", required: true, min: 0, max: 1000000000000},
      {key: "authorizedOn", label: "Billing authorization date", type: "date", required: true, datePolicy: "observed"},
      {key: "source", label: "Terms and limit evidence", type: "text", required: true},
      {key: "authorizedBy", label: "Authorizing contact", type: "text", required: true},
    ],
    validate(values, history) {
      const auth=source(history,values.authorization);
      if (!liveConsent(history,auth)) return 'Choose the current affirmative scope authorization.';
      if (String(values.authorizedOn)<String(auth.values.decidedOn)) return 'Billing authorization predates the scope decision.';
      if (!['Time and materials','Fixed repair'].includes(String(values.method))&&Number(values.limitCents)!==0) return 'Included, warranty and goodwill work have a zero customer limit.';
      if (history.some(e=>e.kind==='billing_terms'&&source(history,e.values.authorization).values.scope===auth.values.scope)) return 'This scope already has terms. Amend the existing authority.';
    },
  },
  {
    kind: "billing_amend",
    title: "Amend a customer-approved service limit",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms"],
    fields: [
      {key: "authority", label: "Original billing authority", type: "event-reference", required: true, referenceKind: "billing_terms"},
      {key: "previous", label: "Terms version being replaced", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "authorization", label: "Current scope authorization", type: "event-reference", required: true, referenceKind: "authorization"},
      {key: "method", label: "Reconfirmed billing method", type: "choice", required: true, options: ["Time and materials", "Fixed repair", "Service agreement included", "Warranty", "Goodwill"]},
      {key: "limitCents", label: "Revised approved limit", type: "integer", required: true, min: 0, max: 1000000000000},
      {key: "authorizedOn", label: "Revised authorization date", type: "date", required: true, datePolicy: "observed"},
      {key: "authorizedBy", label: "Approving contact", type: "text", required: true},
      {key: "source", label: "Amendment reference", type: "text", required: true},
      {key: "reason", label: "Reason for amendment", type: "textarea", required: true},
    ],
    validate(values, history) {
      const root=source(history,values.authority),previous=currentTerms(history,root.id),auth=source(history,values.authorization);
      if (previous.id!==values.previous||!liveConsent(history,auth)||auth.values.scope!==source(history,root.values.authorization).values.scope) return 'Choose the current terms version and consent for the same scope.';
      if (values.method!==previous.values.method) return 'A limit amendment must retain the scope billing method.';
      if (String(values.authorizedOn)<String(previous.values.authorizedOn)||String(values.authorizedOn)<String(auth.values.decidedOn)) return 'The amendment predates the decision it replaces.';
      if (values.limitCents===previous.values.limitCents&&values.authorization===previous.values.authorization) return 'The amended authorization and limit are unchanged.';
      if (!['Time and materials','Fixed repair'].includes(String(values.method))&&Number(values.limitCents)!==0) return 'Included, warranty and goodwill limits must stay zero.';
      if (sumCents(scopeLines(history,root.id).filter(e=>chargeKinds.includes(e.kind)))>BigInt(values.limitCents!)) return 'The revised limit is below the retained charges.';
      if (history.some(e=>e.kind==='billing_amend'&&e.values.authority===root.id&&normalizeRef(e.values.source)===normalizeRef(values.source))) return 'This amendment reference is already recorded.';
    },
  },
  {
    kind: "labor_charge",
    title: "Price time-and-materials labor",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms", "labor_cost"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "cost", label: "Valued service source", type: "event-reference", required: true, referenceKind: "labor_cost"},
      {key: "rateCents", label: "Selling rate per hour", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "source", label: "Selling rate evidence", type: "text", required: true},
    ],
    validate(values, history) {
      return tmProblem(values,history);
    },
    amount(values, history) {
      return pricedAmount(values,history);
    },
  },
  {
    kind: "part_charge",
    title: "Price installed service materials",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms", "part_cost"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "cost", label: "Valued service source", type: "event-reference", required: true, referenceKind: "part_cost"},
      {key: "rateCents", label: "Selling price per installed unit", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "source", label: "Selling rate evidence", type: "text", required: true},
    ],
    validate(values, history) {
      return tmProblem(values,history);
    },
    amount(values, history) {
      return pricedAmount(values,history);
    },
  },
  {
    kind: "travel_charge",
    title: "Price authorized service travel",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms", "travel_cost"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "cost", label: "Valued service source", type: "event-reference", required: true, referenceKind: "travel_cost"},
      {key: "rateCents", label: "Selling rate per mile", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "source", label: "Selling rate evidence", type: "text", required: true},
    ],
    validate(values, history) {
      return tmProblem(values,history);
    },
    amount(values, history) {
      return pricedAmount(values,history);
    },
  },
  {
    kind: "recovery_charge",
    title: "Recover a documented service expense or trade cost",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "cost", label: "Expense or trade valuation", type: "event-reference", required: true, referenceKinds: ["service_expense", "trade_cost"]},
      {key: "chargeCents", label: "Recoverable portion", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "source", label: "Reimbursement authority", type: "text", required: true},
    ],
    validate(values, history) {
      if (BigInt(values.chargeCents!)>BigInt(source(history,values.cost).amountCents!)) return 'Pass-through recovery exceeds the documented cost.';
      return lineProblem(values,history,'Time and materials',String(values.chargeCents));
    },
    amount(values) {
      return String(values.chargeCents);
    },
  },
  {
    kind: "fixed_charge",
    title: "Prepare an authorized fixed repair fee",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms", "completion_ack"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "ack", label: "Customer completion acknowledgment", type: "event-reference", required: true, referenceKind: "completion_ack"},
      {key: "chargeCents", label: "Fixed repair fee", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "source", label: "Fixed fee evidence", type: "text", required: true},
    ],
    validate(values, history) {
      if (source(history,values.ack).values.outcome!=='Accepted') return 'Select an accepted repair completion acknowledgment.';
      const root=authorityRoot(source(history,values.terms));
      if (!currentAcceptance(history,source(history,values.terms),source(history,values.ack))) return 'Choose the current accepted completion for the authorized scope.';
      if (scopeLines(history,root).some(e=>e.kind==='fixed_charge')) return 'A fixed fee already exists for this scope.';
      if (history.some(e=>e.kind==='fixed_charge'&&e.values.ack===values.ack&&!reversed(history,e.id))) return 'This acknowledged repair already has a fixed fee.';
      return lineProblem(values,history,'Fixed repair',String(values.chargeCents));
    },
    amount(values) {
      return String(values.chargeCents);
    },
  },
  {
    kind: "included_cost",
    title: "Allocate agreement-included service cost",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "cost", label: "Valued cost to allocate", type: "event-reference", required: true, referenceKinds: ["labor_cost", "part_cost", "travel_cost", "service_expense", "trade_cost"]},
      {key: "source", label: "Agreement, term and coverage reference", type: "text", required: true},
      {key: "reason", label: "Reason for zero customer charge", type: "textarea", required: true},
    ],
    validate(values, history) {
      return lineProblem(values,history,'Service agreement included','0');
    },
    amount(values, history) {
      return String(source(history,values.cost).amountCents);
    },
  },
  {
    kind: "warranty_cost",
    title: "Allocate a documented warranty cost",
    group: "Customer billing",
    grant: "billing:write",
    requires: ["billing_terms", "warranty"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "cost", label: "Valued cost to allocate", type: "event-reference", required: true, referenceKinds: ["labor_cost", "part_cost", "travel_cost", "service_expense", "trade_cost"]},
      {key: "source", label: "Coverage decision and evidence", type: "text", required: true},
      {key: "reason", label: "Reason for zero customer charge", type: "textarea", required: true},
      {key: "warranty", label: "Service warranty registration", type: "event-reference", required: true, referenceKind: "warranty"},
      {key: "coveredOn", label: "Date of covered service", type: "date", required: true, datePolicy: "observed"},
    ],
    validate(values, history) {
      const warranty=source(history,values.warranty),cost=source(history,values.cost),date=String(values.coveredOn);
      if(date<String(warranty.values.coverageStart)||date>String(warranty.values.coverageEnd))return 'The service date falls outside the recorded warranty term.';
      const pairs:Record<string,[string,string]>={labor_cost:['labor','workedOn'],part_cost:['use','usedOn'],travel_cost:['trip','traveledOn']};
      const pair=pairs[cost.kind];
      if(pair&&date!==source(history,cost.values[pair[0]]).values[pair[1]])return 'Use the work date on the selected field evidence.';
      return lineProblem(values,history,'Warranty','0');
    },
    amount(values, history) {
      return String(source(history,values.cost).amountCents);
    },
  },
  {
    kind: "goodwill_cost",
    title: "Record an approved goodwill cost",
    group: "Customer billing",
    grant: "billing:review",
    requires: ["billing_terms"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "cost", label: "Valued cost to allocate", type: "event-reference", required: true, referenceKinds: ["labor_cost", "part_cost", "travel_cost", "service_expense", "trade_cost"]},
      {key: "source", label: "Internal goodwill authorization", type: "text", required: true},
      {key: "reason", label: "Reason for zero customer charge", type: "textarea", required: true},
      {key: "approvedOn", label: "Office approval date", type: "date", required: true, datePolicy: "observed"},
    ],
    validate(values, history, actor) {
      if(actor===source(history,values.cost).actor)return 'A different billing reviewer must authorize the goodwill allocation.';
      if(String(values.approvedOn)<String(source(history,values.terms).values.authorizedOn))return 'Office goodwill approval cannot precede the selected terms.';
      return lineProblem(values,history,'Goodwill','0');
    },
    amount(values, history) {
      return String(source(history,values.cost).amountCents);
    },
  },
];
