import {correctedQuantity,remainingPickupQuantity} from './material-corrections.js';
import type {ServiceForm} from './forms.js';

export const serviceOperationsForms:ServiceForm[] = [
  {
    kind: "labor_void",
    title: "Correct recorded technician time",
    requires: ["labor_time"],
    fields: [
      {key: "labor", label: "Time entry to void", type: "event-reference", required: true, referenceKind: "labor_time"},
      {key: "voidedOn", label: "Correction date", type: "date", required: true, datePolicy: "observed"},
      {key: "reason", label: "Reason for correcting the time", type: "textarea", required: true},
    ],
    validate(values, history) {
      const labor = history.find(e => e.id === values.labor)!;
      if (String(values.voidedOn) < String(labor.values.workedOn)) return 'The entry date cannot precede the referenced activity.';
      if (history.some(e => e.kind === 'labor_void' && e.values.labor === values.labor)) return 'This source has already been recorded.';
    },
  },
  {
    kind: "part_use",
    title: "Record parts installed from a pickup",
    requires: ["pickup"],
    fields: [
      {key: "pickup", label: "Material pickup", type: "event-reference", required: true, referenceKind: "pickup"},
      {key: "quantity", label: "Quantity installed", type: "integer", required: true, min: 1, max: 1000000},
      {key: "usedOn", label: "Installation date", type: "date", required: true, datePolicy: "observed"},
      {key: "area", label: "Installation location", type: "text", required: true},
      {key: "reference", label: "Installation record reference", type: "text", required: true},
    ],
    validate(values, history) {
      const pickup = history.find(e => e.id === values.pickup)!;
      if (String(values.usedOn) < String(pickup.values.receivedOn)) return 'The entry date cannot precede the referenced activity.';
      if (Number(values.quantity)>remainingPickupQuantity(history,pickup)) return 'Installed quantity exceeds the available pickup balance.';
      if (history.some(e=>e.kind==='part_use'&&e.values.pickup===pickup.id&&!correctedQuantity(history,e.id)&&String(e.values.reference).toLowerCase()===String(values.reference).toLowerCase())) return 'This installation record already uses this pickup.';
    },
  },
  {
    kind: "part_unused",
    title: "Return unused service parts",
    requires: ["pickup"],
    fields: [
      {key: "pickup", label: "Original material pickup", type: "event-reference", required: true, referenceKind: "pickup"},
      {key: "quantity", label: "Quantity returned unused", type: "integer", required: true, min: 1, max: 1000000},
      {key: "returnedOn", label: "Return date", type: "date", required: true, datePolicy: "observed"},
      {key: "destination", label: "Returned to", type: "text", required: true},
      {key: "reference", label: "Return receipt or reference", type: "text", required: true},
    ],
    validate(values, history) {
      const pickup = history.find(e => e.id === values.pickup)!;
      if (String(values.returnedOn) < String(pickup.values.receivedOn)) return 'The entry date cannot precede the referenced activity.';
      if (Number(values.quantity)>remainingPickupQuantity(history,pickup)) return 'Only unused quantities remaining on this pickup can be returned.';
      if (history.some(e=>e.kind==='part_unused'&&e.values.pickup===pickup.id&&!correctedQuantity(history,e.id)&&String(e.values.reference).toLowerCase()===String(values.reference).toLowerCase())) return 'This return already uses that receipt.';
    },
  },
  {
    kind: "service_trip",
    title: "Record a service trip",
    fields: [
      {key: "traveledOn", label: "Travel date", type: "date", required: true, datePolicy: "observed"},
      {key: "vehicle", label: "Vehicle or fleet ID", type: "text", required: true},
      {key: "driver", label: "Driver", type: "text", required: true},
      {key: "startTenths", label: "Start odometer (tenths of a mile)", type: "integer", required: true, min: 0, max: 99999999},
      {key: "endTenths", label: "End odometer (tenths of a mile)", type: "integer", required: true, min: 0, max: 99999999},
      {key: "allocatedTenths", label: "Miles allocated to this ticket (tenths)", type: "integer", required: true, min: 1, max: 999999},
      {key: "reference", label: "Trip log reference", type: "text", required: true},
      {key: "purpose", label: "Route and purpose", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.traveledOn)<String(history[0]!.values.reportedOn)) return 'The travel date cannot precede service intake.';
      const distance=Number(values.endTenths)-Number(values.startTenths);
      if (distance<Number(values.allocatedTenths)) return 'Assigned mileage must fit within the positive odometer difference.';
      const norm=(v:unknown)=>String(v).normalize('NFKC').trim().toLowerCase();
      if (history.some(e=>e.kind==='service_trip'&&norm(e.values.vehicle)===norm(values.vehicle)&&(norm(e.values.reference)===norm(values.reference)||(e.values.traveledOn===values.traveledOn&&Number(e.values.startTenths)<Number(values.endTenths)&&Number(values.startTenths)<Number(e.values.endTenths))))) return 'This vehicle trip or odometer interval is already recorded on this ticket.';
    },
  },
  {
    kind: "completion_ack",
    title: "Record the customer’s service completion acknowledgment",
    requires: ["repair", "scope"],
    fields: [
      {key: "repair", label: "Completed repair", type: "event-reference", required: true, referenceKind: "repair"},
      {key: "scope", label: "Completed service scope", type: "event-reference", required: true, referenceKind: "scope"},
      {key: "ackOn", label: "Acknowledgment date", type: "date", required: true, datePolicy: "observed"},
      {key: "contact", label: "Customer or site representative", type: "text", required: true},
      {key: "outcome", label: "Completion response", type: "choice", required: true, options: ["Accepted", "Accepted with exceptions", "Declined"]},
      {key: "reference", label: "Acknowledgment evidence", type: "text", required: true},
      {key: "exceptions", label: "Exceptions or reason", type: "textarea", required: false},
    ],
    validate(values, history) {
      const repair = history.find(e => e.id === values.repair)!;
      if (String(values.ackOn) < String(repair.values.completedOn)) return 'The entry date cannot precede the referenced activity.';
      if (values.outcome!=='Accepted'&&!values.exceptions) return 'Describe the exceptions or reason for declining.';
      if (history.some(e=>e.kind==='completion_ack'&&e.values.repair===values.repair&&String(e.values.reference).toLowerCase()===String(values.reference).toLowerCase())) return 'That acknowledgment evidence is already recorded.';
    },
  },
];
