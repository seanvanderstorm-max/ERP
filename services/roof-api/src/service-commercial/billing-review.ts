import {approvedProblem,packetPosition,packetProblem,previouslyHanded,reviewProblem} from './packet-rules.js';
import {normalizeRef,reversed,source} from './cost-math.js';
import {activeHolds,authorityRoot,currentAcceptance,lineKinds,sumCents} from './billing-rules.js';
import type {CommercialForm} from './forms.js';

export const billingReviewForms:CommercialForm[] = [
  {
    kind: "bill_line_void",
    title: "Reverse a service cost or charge before invoicing",
    group: "Controller review",
    grant: "billing:review",
    fields: [
      {key: "line", label: "Entry to reverse", type: "event-reference", required: true, referenceKinds: ["labor_cost", "part_cost", "travel_cost", "service_expense", "trade_cost", "labor_charge", "part_charge", "travel_charge", "recovery_charge", "fixed_charge", "fixed_cost_allocation", "included_cost", "warranty_cost", "goodwill_cost"]},
      {key: "source", label: "Correction evidence", type: "text", required: true},
      {key: "reason", label: "Reason for reversal", type: "textarea", required: true},
    ],
    validate(values, history) {
      const line=source(history,values.line);
      if (reversed(history,line.id)) return 'This entry already has a reversal.';
      if (history.some(e=>e.kind==='fixed_cost_allocation'&&e.values.fee===line.id&&!reversed(history,e.id))) return 'Reverse the costs assigned to this fixed fee before reversing the fee itself.';
      if (history.some(e=>lineKinds.includes(e.kind)&&e.values.cost===line.id&&!reversed(history,e.id))) return 'Reverse the dependent billing disposition first.';
      if (lineKinds.includes(line.kind)&&previouslyHanded(history,authorityRoot(source(history,line.values.terms)))>=line.revision) return 'This line belongs to a recorded invoice or controller handoff. Record an external credit or discrepancy instead.';
    },
    amount(values, history) {
      return -BigInt(source(history,values.line).amountCents??'0')===0n?'0':(-BigInt(source(history,values.line).amountCents!)).toString();
    },
  },
  {
    kind: "billing_packet",
    title: "Prepare a service billing packet",
    group: "Controller review",
    grant: "billing:write",
    requires: ["billing_terms", "completion_ack"],
    fields: [
      {key: "terms", label: "Current service billing terms", type: "event-reference", required: true, referenceKinds: ["billing_terms", "billing_amend"]},
      {key: "ack", label: "Customer completion acknowledgment", type: "event-reference", required: true, referenceKind: "completion_ack"},
      {key: "preparedOn", label: "Preparation date", type: "date", required: true, datePolicy: "observed"},
      {key: "confirmedCents", label: "Customer amount confirmed", type: "integer", required: true, min: 0, max: 1000000000000},
      {key: "reference", label: "Packet reference", type: "text", required: true},
      {key: "basis", label: "Scope and charge reconciliation", type: "textarea", required: true},
    ],
    validate(values, history) {
      const terms=source(history,values.terms),ack=source(history,values.ack);
      if (!currentAcceptance(history,terms,ack)||String(values.preparedOn)<String(ack.values.ackOn)||String(values.preparedOn)<String(terms.values.authorizedOn)) return 'Use the current accepted completion for this scope and a preparation date after the supporting decisions.';
      if (history.some(e=>e.kind==='billing_packet'&&normalizeRef(e.values.reference)===normalizeRef(values.reference))) return 'Choose a unique packet reference when preparing a new version.';
      const problem=packetProblem(history,terms);if(problem)return problem;
      if (packetPosition(history,terms).amount!==String(values.confirmedCents)) return 'The confirmed amount must equal the unissued customer charges for this scope.';
    },
    amount(values, history) {
      return packetPosition(history,source(history,values.terms)).amount;
    },
  },
  {
    kind: "packet_review",
    title: "Approve or return a prepared service packet",
    group: "Controller review",
    grant: "billing:review",
    requires: ["billing_packet"],
    fields: [
      {key: "packet", label: "Prepared billing packet", type: "event-reference", required: true, referenceKind: "billing_packet"},
      {key: "decision", label: "Review decision", type: "choice", required: true, options: ["Approved", "Return for correction"]},
      {key: "reviewedOn", label: "Packet review date", type: "date", required: true, datePolicy: "observed"},
      {key: "reason", label: "Review findings", type: "textarea", required: true},
    ],
    validate(values, history, actor) {
      const packet=source(history,values.packet);
      if (actor===packet.actor) return 'A different member must review this prepared packet.';
      if (String(values.reviewedOn)<String(packet.values.preparedOn)) return 'A review cannot precede packet preparation.';
      if (history.some(e => e.kind === 'packet_review' && e.values.packet === values.packet)) return 'This source has already been recorded.';
      if (values.decision==='Approved')return reviewProblem(history,packet);
    },
    amount(values, history) {
      return values.decision==='Approved'?String(source(history,values.packet).amountCents):'0';
    },
  },
  {
    kind: "invoice_observed",
    title: "Record the external invoice for an approved packet",
    group: "Controller review",
    grant: "billing:submit",
    requires: ["packet_review"],
    fields: [
      {key: "review", label: "Approved packet review", type: "event-reference", required: true, referenceKind: "packet_review"},
      {key: "system", label: "External accounting system", type: "choice", required: true, options: ["QuickBooks", "Sage", "Other"]},
      {key: "invoiceRef", label: "External invoice and line reference", type: "text", required: true},
      {key: "issuedOn", label: "External invoice date", type: "date", required: true, datePolicy: "observed"},
      {key: "invoiceCents", label: "Invoiced ticket amount", type: "integer", required: true, min: 1, max: 1000000000000},
    ],
    validate(values, history) {
      const review=source(history,values.review),issue=approvedProblem(history,review);if(issue)return issue;
      if (String(values.issuedOn)<String(review.values.reviewedOn)) return 'Record a date on or after the packet review.';
      if (BigInt(values.invoiceCents!)!==BigInt(review.amountCents??'0')) return 'The external invoice allocation must match this approved packet.';
      if (history.some(e=>e.kind==='invoice_observed'&&(e.values.review===review.id||(e.values.system===values.system&&normalizeRef(e.values.invoiceRef)===normalizeRef(values.invoiceRef))))) return 'This packet or external invoice line was already recorded.';
    },
    amount(values) {
      return String(values.invoiceCents);
    },
  },
  {
    kind: "credit_observed",
    title: "Record an external credit against the service invoice",
    group: "Controller review",
    grant: "billing:submit",
    requires: ["invoice_observed"],
    fields: [
      {key: "invoice", label: "Recorded external invoice", type: "event-reference", required: true, referenceKind: "invoice_observed"},
      {key: "creditRef", label: "External credit memo and line reference", type: "text", required: true},
      {key: "creditedOn", label: "Credit memo date", type: "date", required: true, datePolicy: "observed"},
      {key: "creditCents", label: "Credit allocated to this invoice", type: "integer", required: true, min: 1, max: 1000000000000},
      {key: "reason", label: "Credit reason", type: "textarea", required: true},
    ],
    validate(values, history) {
      const invoice=source(history,values.invoice);
      if (String(values.creditedOn) < String(invoice.values.issuedOn)) return 'The entry date cannot precede the referenced activity.';
      if (history.some(e=>e.kind==='credit_observed'&&e.values.invoice===invoice.id&&normalizeRef(e.values.creditRef)===normalizeRef(values.creditRef))) return 'This credit memo allocation is already recorded.';
      const credits=sumCents(history.filter(e=>e.kind==='credit_observed'&&e.values.invoice===invoice.id));
      if (credits+BigInt(values.creditCents!)>BigInt(invoice.amountCents!)) return 'The credit exceeds the remaining invoice allocation.';
    },
    amount(values) {
      return String(values.creditCents);
    },
  },
  {
    kind: "invoice_reconcile",
    title: "Reconcile external service charges and credits",
    group: "Controller review",
    grant: "billing:review",
    requires: ["invoice_observed"],
    fields: [
      {key: "invoice", label: "External invoice to reconcile", type: "event-reference", required: true, referenceKind: "invoice_observed"},
      {key: "comparedOn", label: "Comparison date", type: "date", required: true, datePolicy: "observed"},
      {key: "externalNetCents", label: "Net externally invoiced, before payments", type: "integer", required: true, min: 0, max: 1000000000000},
      {key: "result", label: "Comparison result", type: "choice", required: true, options: ["Matched", "Difference"]},
      {key: "source", label: "External reconciliation evidence", type: "text", required: true},
      {key: "explanation", label: "Difference explanation", type: "textarea", required: false},
    ],
    validate(values, history) {
      const invoice=source(history,values.invoice),credits=history.filter(e=>e.kind==='credit_observed'&&e.values.invoice===invoice.id);
      if (String(values.comparedOn)<String(invoice.values.issuedOn)||credits.some(e=>String(e.values.creditedOn)>String(values.comparedOn))) return 'Use a comparison date covering this invoice and all recorded credits.';
      const expected=BigInt(invoice.amountCents!)-sumCents(credits),matches=expected===BigInt(values.externalNetCents!);
      if (matches!==(values.result==='Matched')||(!matches&&!values.explanation)) return 'Choose the calculated comparison result and explain any difference.';
      if (history.some(e=>e.kind==='invoice_reconcile'&&e.values.invoice===invoice.id&&normalizeRef(e.values.source)===normalizeRef(values.source))) return 'This reconciliation evidence has already been recorded.';
    },
    amount(values) {
      return String(values.externalNetCents);
    },
  },
  {
    kind: "billing_hold",
    title: "Place a service billing hold",
    group: "Controller review",
    grant: "billing:write",
    fields: [
      {key: "category", label: "Billing hold reason", type: "choice", required: true, options: ["Customer dispute", "Missing evidence", "Incorrect cost or rate", "External document difference", "Other"]},
      {key: "reference", label: "Hold reference", type: "text", required: true},
      {key: "openedOn", label: "Hold opened on", type: "date", required: true, datePolicy: "observed"},
      {key: "followUpOn", label: "Hold follow-up date", type: "date", required: true},
      {key: "owner", label: "Responsible person", type: "text", required: true},
      {key: "detail", label: "Issue to resolve", type: "textarea", required: true},
    ],
    validate(values, history) {
      if (String(values.openedOn)<String(history.find(e=>e.kind==='intake')!.values.reportedOn)||String(values.followUpOn)<String(values.openedOn)) return 'Choose a hold date after intake and a follow-up on or after that date.';
      if (history.some(e=>e.kind==='billing_hold'&&normalizeRef(e.values.reference)===normalizeRef(values.reference))) return 'This ticket already has that hold reference.';
    },
  },
  {
    kind: "hold_release",
    title: "Resolve a service billing hold",
    group: "Controller review",
    grant: "billing:review",
    requires: ["billing_hold"],
    fields: [
      {key: "hold", label: "Billing hold to resolve", type: "event-reference", required: true, referenceKind: "billing_hold"},
      {key: "resolvedOn", label: "Resolution date", type: "date", required: true, datePolicy: "observed"},
      {key: "resolution", label: "How the hold was resolved", type: "textarea", required: true},
      {key: "source", label: "Resolution evidence", type: "text", required: true},
    ],
    validate(values, history) {
      const hold = history.find(e => e.id === values.hold)!;
      if (String(values.resolvedOn) < String(hold.values.openedOn)) return 'The entry date cannot precede the referenced activity.';
      if (history.some(e => e.kind === 'hold_release' && e.values.hold === values.hold)) return 'This source has already been recorded.';
    },
  },
  {
    kind: "controller_handoff",
    title: "Prepare the reconciled service controller handoff",
    group: "Controller review",
    grant: "billing:submit",
    requires: ["packet_review"],
    fields: [
      {key: "review", label: "Approved service packet", type: "event-reference", required: true, referenceKind: "packet_review"},
      {key: "reconciliation", label: "External invoice reconciliation", type: "event-reference", required: false, referenceKind: "invoice_reconcile"},
      {key: "handedOn", label: "Handoff date", type: "date", required: true, datePolicy: "observed"},
      {key: "followUpOn", label: "Controller follow-up date", type: "date", required: true},
      {key: "desk", label: "Receiving controller or desk", type: "text", required: true},
      {key: "reference", label: "Internal handoff reference", type: "text", required: true},
    ],
    validate(values, history) {
      const review=source(history,values.review);
      if (review.values.decision!=='Approved'||activeHolds(history).length) return 'Choose an approved packet and resolve all ticket billing holds first.';
      if (String(values.handedOn)<String(review.values.reviewedOn)||String(values.followUpOn)<String(values.handedOn)) return 'Check the handoff date against approval and follow-up dates.';
      if (history.some(e=>e.kind==='controller_handoff'&&normalizeRef(e.values.reference)===normalizeRef(values.reference))) return 'This handoff reference is already recorded.';
      const previous=history.findLast(e=>e.kind==='controller_handoff'&&e.values.review===review.id);
      if(previous){
        const returned=history.find(e=>e.kind==='handoff_receipt'&&e.values.handoff===previous.id&&e.values.outcome==='Returned for correction');
        if(!returned)return 'This packet already has a pending or accepted handoff.';
        if(!values.reconciliation||source(history,values.reconciliation).revision<=returned.revision)return 'Reconcile the invoice again after the controller return, or prepare a fresh zero-charge packet.';
      }
      if (BigInt(review.amountCents??'0')===0n){
        if(values.reconciliation)return 'An approved zero-charge packet has no outside invoice to reconcile.';
        return approvedProblem(history,review);
      }
      if(!values.reconciliation)return 'Select the current matched reconciliation for this invoiced packet.';
      const rec=source(history,values.reconciliation),invoice=source(history,rec.values.invoice);
      if (invoice.values.review!==review.id||rec.values.result!=='Matched'||String(values.handedOn)<String(rec.values.comparedOn)) return 'This reconciliation must match the invoice for this approved packet.';
      if (history.some(e=>['credit_observed','invoice_reconcile'].includes(e.kind)&&e.values.invoice===invoice.id&&e.revision>rec.revision)) return 'A later credit or comparison requires a fresh matched reconciliation.';
    },
  },
  {
    kind: "handoff_receipt",
    title: "Record controller acceptance or return of the handoff",
    group: "Controller review",
    grant: "billing:review",
    requires: ["controller_handoff"],
    fields: [
      {key: "handoff", label: "Controller handoff", type: "event-reference", required: true, referenceKind: "controller_handoff"},
      {key: "receivedOn", label: "Controller receipt date", type: "date", required: true, datePolicy: "observed"},
      {key: "outcome", label: "Handoff outcome", type: "choice", required: true, options: ["Accepted", "Returned for correction"]},
      {key: "reference", label: "Receipt evidence", type: "text", required: true},
      {key: "notes", label: "Controller response", type: "textarea", required: true},
      {key: "followUpOn", label: "Return follow-up date", type: "date", required: false},
    ],
    validate(values, history, actor) {
      const transfer=source(history,values.handoff);
      if(actor===transfer.actor)return 'A different member must acknowledge the controller handoff.';
      if (String(values.receivedOn) < String(transfer.values.handedOn)) return 'The entry date cannot precede the referenced activity.';
      if (values.outcome==='Returned for correction'&&(!values.followUpOn||String(values.followUpOn)<String(values.receivedOn))) return 'Schedule follow-up on or after this return.';
      if (values.outcome==='Accepted'&&values.followUpOn) return 'Only a returned handoff needs a correction follow-up.';
      if (values.outcome==='Accepted'&&activeHolds(history).length)return 'Resolve current billing holds before accepting the handoff.';
      if (!transfer.values.reconciliation&&values.outcome==='Accepted'){
        const approval=source(history,transfer.values.review),packet=source(history,approval.values.packet);
        const newest=history.findLast(e=>!e.ticketRevision);
        if(newest?.sha256!==packet.ticketSha256||history.some(e=>e.ticketRevision&&e.revision>transfer.revision&&!['billing_hold','hold_release','handoff_receipt'].includes(e.kind)))return 'The zero-charge packet evidence changed. Return it for correction.';
      }
      if (transfer.values.reconciliation&&values.outcome==='Accepted'){
        const rec=source(history,transfer.values.reconciliation);
        if(history.some(e=>['invoice_reconcile','credit_observed'].includes(e.kind)&&e.values.invoice===rec.values.invoice&&e.revision>rec.revision))return 'The invoice changed after handoff. Return it for correction.';
      }
      if (history.some(e => e.kind === 'handoff_receipt' && e.values.handoff === values.handoff)) return 'This source has already been recorded.';
    },
  },
];
