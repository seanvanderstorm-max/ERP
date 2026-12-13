import {duplicateCost,normalizeRef,rateAmount,reversed,source} from './cost-math.js';
import type {CommercialForm} from './forms.js';

export const serviceCostsForms:CommercialForm[] = [
  {
    kind: "part_cost",
    title: "Value installed service parts",
    group: "Service costs",
    grant: "cost:write",
    requires: ["part_use"],
    fields: [
      {key: "use", label: "Installed parts entry", type: "event-reference", required: true, referenceKind: "part_use"},
      {key: "rateCents", label: "Cost per installed unit", type: "integer", required: true, min: 0, max: 1000000000000},
      {key: "source", label: "Unit cost evidence", type: "text", required: true},
    ],
    validate(values, history) {
      if (history.some(e=>e.kind==='part_quantity_void'&&e.values.entry===values.use)) return 'This installation quantity was corrected.';
      if (duplicateCost(history,'part_cost','use',values.use)) return 'This installed quantity already has a current valuation.';
    },
    amount(values, history) {
      return rateAmount(Number(source(history,values.use).values.quantity),values.rateCents,1);
    },
  },
  {
    kind: "travel_cost",
    title: "Value allocated service mileage",
    group: "Service costs",
    grant: "cost:write",
    requires: ["service_trip"],
    fields: [
      {key: "trip", label: "Service trip", type: "event-reference", required: true, referenceKind: "service_trip"},
      {key: "rateCents", label: "Cost per mile", type: "integer", required: true, min: 0, max: 1000000000000},
      {key: "source", label: "Mileage rate evidence", type: "text", required: true},
    ],
    validate(values, history) {
      if (duplicateCost(history,'travel_cost','trip',values.trip)) return 'This trip allocation already has a current cost.';
    },
    amount(values, history) {
      return rateAmount(Number(source(history,values.trip).values.allocatedTenths),values.rateCents,10);
    },
  },
  {
    kind: "service_expense",
    title: "Record a service expense from a receipt",
    group: "Service costs",
    grant: "cost:write",
    fields: [
      {key: "category", label: "Expense category", type: "choice", required: true, options: ["Toll", "Parking", "Equipment rental", "Permit", "Other"]},
      {key: "spentOn", label: "Expense date", type: "date", required: true, datePolicy: "observed"},
      {key: "vendor", label: "Payee", type: "text", required: true},
      {key: "reference", label: "Receipt and line reference", type: "text", required: true},
      {key: "costCents", label: "Ticket share of receipt", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "purpose", label: "Reason for charge", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.spentOn)<String(history.find(e=>e.kind==='intake')!.values.reportedOn)) return 'The expense date precedes service intake.';
      if (history.some(e=>e.kind==='service_expense'&&!reversed(history,e.id)&&normalizeRef(e.values.vendor)===normalizeRef(values.vendor)&&normalizeRef(e.values.reference)===normalizeRef(values.reference))) return 'That payee receipt line is already costed on this ticket.';
    },
    amount(values) {
      return String(values.costCents);
    },
  },
  {
    kind: "trade_cost",
    title: "Record subcontract service cost",
    group: "Service costs",
    grant: "cost:write",
    requires: ["partner"],
    fields: [
      {key: "partner", label: "Trade partner assignment", type: "event-reference", required: true, referenceKind: "partner"},
      {key: "billedOn", label: "Trade document date", type: "date", required: true, datePolicy: "observed"},
      {key: "reference", label: "Trade invoice and line reference", type: "text", required: true},
      {key: "costCents", label: "Allocated subcontract cost", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "work", label: "Subcontract work documented", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.billedOn)<String(history.find(e=>e.kind==='intake')!.values.reportedOn)) return 'The trade document date precedes service intake.';
      const company=normalizeRef(source(history,values.partner).values.company);
      if (history.some(e=>e.kind==='trade_cost'&&!reversed(history,e.id)&&normalizeRef(source(history,e.values.partner).values.company)===company&&normalizeRef(e.values.reference)===normalizeRef(values.reference))) return 'That trade document line is already costed on this ticket.';
    },
    amount(values) {
      return String(values.costCents);
    },
  },
];
