import {handoffAccess} from '../handoff/service.js';
import {costAccess} from '../job-costs/service.js';
import {completionAccess} from '../completion/service.js';
import {fieldAccess} from '../field/service.js';
import {productionAccess} from '../production/service.js';
import {caseAccess} from '../delivery-resolution/service.js';
import {materialReceiptAccess} from '../material-receipts/service.js';
import {purchasingAccess} from '../purchasing/service.js';
import {requireGrant} from '../auth/context.js';
import type {RequestContext} from '../auth/context.js';

export type BaselineSource = {
  record: string;
  history: string;
  foreignKey: string;
  kind?: string;
  inspectionHistory?: boolean;
  access: (context: RequestContext) => void;
};
export type Measure = {
  key: string;
  group: string;
  title: string;
  from: string;
  to: string | null;
  source: BaselineSource;
};
const estimateHistory: BaselineSource = {
  "record": "estimate",
  "history": "estimate_version",
  "foreignKey": "estimate_id",
  access: ctx => { for (const grant of ["estimates:read", "inspections:read"]) requireGrant(ctx,grant); }
};

const proposalHistory: BaselineSource = {
  "record": "proposal",
  "history": "proposal_version",
  "foreignKey": "proposal_id",
  access: ctx => { for (const grant of ["proposals:read", "estimates:read", "inspections:read", "customers:read", "properties:read"]) requireGrant(ctx,grant); }
};

const inspectionHistory: BaselineSource = {
  "record": "inspection",
  "history": "inspection_history",
  "foreignKey": "inspection_id",
  "inspectionHistory": true,
  access: ctx => { for (const grant of ["inspections:read"]) requireGrant(ctx,grant); }
};

const deliveryHistory: BaselineSource = {
  "record": "delivery",
  "history": "delivery_version",
  "foreignKey": "delivery_id",
  access: ctx => { for (const grant of ["deliveries:read", "proposals:read", "estimates:read", "inspections:read", "customers:read", "properties:read"]) requireGrant(ctx,grant); }
};

const contractHistory: BaselineSource = {
  "record": "contract",
  "history": "contract_version",
  "foreignKey": "contract_id",
  access: ctx => { for (const grant of ["contracts:read", "jobs:read", "deliveries:read", "proposals:read", "estimates:read", "inspections:read", "customers:read", "properties:read"]) requireGrant(ctx,grant); }
};

const takeoffHistory: BaselineSource = {
  "record": "takeoff",
  "history": "takeoff_version",
  "foreignKey": "takeoff_id",
  access: ctx => { for (const grant of ["takeoffs:read", "jobs:read", "documents:read", "properties:read"]) requireGrant(ctx,grant); }
};

const orderHistory: BaselineSource = {
  "record": "purchase_record",
  "history": "purchase_version",
  "foreignKey": "record_id",
  "kind": "order",
  access: purchasingAccess
};

const issueHistory: BaselineSource = {
  "record": "purchase_issue",
  "history": "purchase_issue_event",
  "foreignKey": "issue_id",
  access: purchasingAccess
};

const receiptHistory: BaselineSource = {
  "record": "material_receipt",
  "history": "material_receipt_version",
  "foreignKey": "record_id",
  access: materialReceiptAccess
};

const caseHistory: BaselineSource = {
  "record": "delivery_case",
  "history": "delivery_case_version",
  "foreignKey": "record_id",
  access: caseAccess
};

const planHistory: BaselineSource = {
  "record": "production_record",
  "history": "production_version",
  "foreignKey": "record_id",
  "kind": "plan",
  access: productionAccess
};

const fieldHistory: BaselineSource = {
  "record": "field_record",
  "history": "field_version",
  "foreignKey": "record_id",
  access: fieldAccess
};

const progressHistory: BaselineSource = {
  "record": "completion_record",
  "history": "completion_version",
  "foreignKey": "record_id",
  "kind": "progress",
  access: completionAccess
};

const punchHistory: BaselineSource = {
  "record": "completion_record",
  "history": "completion_version",
  "foreignKey": "record_id",
  "kind": "punch",
  access: completionAccess
};

const closeoutHistory: BaselineSource = {
  "record": "completion_record",
  "history": "completion_version",
  "foreignKey": "record_id",
  "kind": "closeout",
  access: completionAccess
};

const sourceHistory: BaselineSource = {
  "record": "cost_record",
  "history": "cost_version",
  "foreignKey": "record_id",
  "kind": "source",
  access: costAccess
};

const allocationHistory: BaselineSource = {
  "record": "cost_record",
  "history": "cost_version",
  "foreignKey": "record_id",
  "kind": "allocation",
  access: costAccess
};

const changeHistory: BaselineSource = {
  "record": "cost_record",
  "history": "cost_version",
  "foreignKey": "record_id",
  "kind": "change",
  access: costAccess
};

const varianceHistory: BaselineSource = {
  "record": "cost_record",
  "history": "cost_version",
  "foreignKey": "record_id",
  "kind": "variance",
  access: costAccess
};

const matchHistory: BaselineSource = {
  "record": "handoff_record",
  "history": "handoff_version",
  "foreignKey": "record_id",
  "kind": "match",
  access: handoffAccess
};

const packageHistory: BaselineSource = {
  "record": "handoff_record",
  "history": "handoff_version",
  "foreignKey": "record_id",
  "kind": "package",
  access: handoffAccess
};

export const measures: Measure[] = [
  {"key": "estimate-draft-to-in-review", "group": "Estimate turnaround", "title": "Time to submit an estimate", "from": "draft", "to": "in_review", "source": estimateHistory},

  {"key": "estimate-in-review-to-approved", "group": "Estimate turnaround", "title": "Time to approve a submitted estimate", "from": "in_review", "to": "approved", "source": estimateHistory},

  {"key": "estimate-in-review-to-draft", "group": "Estimate turnaround", "title": "Estimate reviews returned for changes", "from": "in_review", "to": "draft", "source": estimateHistory},

  {"key": "estimate-in-review-open", "group": "Estimate turnaround", "title": "Estimates waiting for pricing approval", "from": "in_review", "to": null, "source": estimateHistory},

  {"key": "estimate-draft-open", "group": "Estimate turnaround", "title": "Age of unsubmitted estimate drafts", "from": "draft", "to": null, "source": estimateHistory},

  {"key": "proposal-draft-to-in-review", "group": "Customer proposals", "title": "Time to prepare a proposal for review", "from": "draft", "to": "in_review", "source": proposalHistory},

  {"key": "proposal-in-review-to-prepared", "group": "Customer proposals", "title": "Time to clear a proposal for delivery", "from": "in_review", "to": "prepared", "source": proposalHistory},

  {"key": "proposal-in-review-to-draft", "group": "Customer proposals", "title": "Proposals returned for rewriting", "from": "in_review", "to": "draft", "source": proposalHistory},

  {"key": "proposal-prepared-to-draft", "group": "Customer proposals", "title": "Prepared proposals reopened for revision", "from": "prepared", "to": "draft", "source": proposalHistory},

  {"key": "proposal-in-review-open", "group": "Customer proposals", "title": "Proposals awaiting a reviewer", "from": "in_review", "to": null, "source": proposalHistory},

  {"key": "inspection-scheduled-to-in-progress", "group": "Property inspections", "title": "Time from scheduling to first inspection work", "from": "scheduled", "to": "in_progress", "source": inspectionHistory},

  {"key": "inspection-in-progress-to-completed", "group": "Property inspections", "title": "Time from first field findings to completion", "from": "in_progress", "to": "completed", "source": inspectionHistory},

  {"key": "inspection-completed-to-in-progress", "group": "Property inspections", "title": "Completed inspections reopened", "from": "completed", "to": "in_progress", "source": inspectionHistory},

  {"key": "inspection-scheduled-to-cancelled", "group": "Property inspections", "title": "Inspection appointments cancelled before field work", "from": "scheduled", "to": "cancelled", "source": inspectionHistory},

  {"key": "inspection-in-progress-open", "group": "Property inspections", "title": "Inspections with unfinished findings", "from": "in_progress", "to": null, "source": inspectionHistory},

  {"key": "delivery-prepared-to-authorized", "group": "Proposal delivery and signatures", "title": "Time to authorize a prepared delivery", "from": "prepared", "to": "authorized", "source": deliveryHistory},

  {"key": "delivery-authorized-to-sent", "group": "Proposal delivery and signatures", "title": "Time from authorization to sending", "from": "authorized", "to": "sent", "source": deliveryHistory},

  {"key": "delivery-sent-to-viewed", "group": "Proposal delivery and signatures", "title": "Time to first recorded proposal view", "from": "sent", "to": "viewed", "source": deliveryHistory},

  {"key": "delivery-viewed-to-executed", "group": "Proposal delivery and signatures", "title": "Time from proposal view to signature", "from": "viewed", "to": "executed", "source": deliveryHistory},

  {"key": "delivery-viewed-to-declined", "group": "Proposal delivery and signatures", "title": "Viewed proposals declined", "from": "viewed", "to": "declined", "source": deliveryHistory},

  {"key": "delivery-sent-open", "group": "Proposal delivery and signatures", "title": "Sent proposals awaiting a first response", "from": "sent", "to": null, "source": deliveryHistory},

  {"key": "delivery-viewed-open", "group": "Proposal delivery and signatures", "title": "Viewed proposals awaiting a decision", "from": "viewed", "to": null, "source": deliveryHistory},

  {"key": "contract-recorded-to-accepted", "group": "Signed contracts", "title": "Time to accept a recorded contract", "from": "recorded", "to": "accepted", "source": contractHistory},

  {"key": "contract-accepted-to-converted", "group": "Signed contracts", "title": "Time to convert an accepted contract to a job", "from": "accepted", "to": "converted", "source": contractHistory},

  {"key": "contract-recorded-open", "group": "Signed contracts", "title": "Contracts awaiting independent acceptance", "from": "recorded", "to": null, "source": contractHistory},

  {"key": "contract-accepted-open", "group": "Signed contracts", "title": "Accepted contracts awaiting job creation", "from": "accepted", "to": null, "source": contractHistory},

  {"key": "takeoff-intake-to-review-ready", "group": "Takeoff processing", "title": "Time to produce a reviewable takeoff", "from": "intake", "to": "review_ready", "source": takeoffHistory},

  {"key": "takeoff-review-ready-to-reviewed", "group": "Takeoff processing", "title": "Time to verify extracted quantities", "from": "review_ready", "to": "reviewed", "source": takeoffHistory},

  {"key": "takeoff-intake-to-failed", "group": "Takeoff processing", "title": "Takeoff processing failures after intake", "from": "intake", "to": "failed", "source": takeoffHistory},

  {"key": "takeoff-review-ready-open", "group": "Takeoff processing", "title": "Takeoffs awaiting quantity review", "from": "review_ready", "to": null, "source": takeoffHistory},

  {"key": "takeoff-failed-open", "group": "Takeoff processing", "title": "Unrecovered takeoff failures", "from": "failed", "to": null, "source": takeoffHistory},

  {"key": "order-draft-to-in-review", "group": "Purchase order preparation", "title": "Time to submit a purchase order", "from": "draft", "to": "in_review", "source": orderHistory},

  {"key": "order-in-review-to-prepared", "group": "Purchase order preparation", "title": "Time to clear a purchase order for issuance", "from": "in_review", "to": "prepared", "source": orderHistory},

  {"key": "order-in-review-to-draft", "group": "Purchase order preparation", "title": "Purchase orders returned for correction", "from": "in_review", "to": "draft", "source": orderHistory},

  {"key": "order-in-review-open", "group": "Purchase order preparation", "title": "Purchase orders waiting for review", "from": "in_review", "to": null, "source": orderHistory},

  {"key": "issue-authorized-to-queued", "group": "Supplier issuance", "title": "Time to queue an authorized supplier order", "from": "authorized", "to": "queued", "source": issueHistory},

  {"key": "issue-processing-to-sent", "group": "Supplier issuance", "title": "Time to record successful supplier dispatch", "from": "processing", "to": "sent", "source": issueHistory},

  {"key": "issue-processing-to-acknowledged", "group": "Supplier issuance", "title": "Time from supplier dispatch attempt to acknowledgement", "from": "processing", "to": "acknowledged", "source": issueHistory},

  {"key": "issue-uncertain-open", "group": "Supplier issuance", "title": "Orders with uncertain supplier dispatch", "from": "uncertain", "to": null, "source": issueHistory},

  {"key": "issue-sent-open", "group": "Supplier issuance", "title": "Issued orders awaiting acknowledgement", "from": "sent", "to": null, "source": issueHistory},

  {"key": "receipt-draft-to-in-review", "group": "Material receiving", "title": "Time to submit a material receipt", "from": "draft", "to": "in_review", "source": receiptHistory},

  {"key": "receipt-in-review-to-accepted", "group": "Material receiving", "title": "Time to verify received materials", "from": "in_review", "to": "accepted", "source": receiptHistory},

  {"key": "receipt-in-review-to-draft", "group": "Material receiving", "title": "Material receipts returned for correction", "from": "in_review", "to": "draft", "source": receiptHistory},

  {"key": "receipt-draft-open", "group": "Material receiving", "title": "Unsubmitted material receipts", "from": "draft", "to": null, "source": receiptHistory},

  {"key": "receipt-in-review-open", "group": "Material receiving", "title": "Material receipts awaiting acceptance", "from": "in_review", "to": null, "source": receiptHistory},

  {"key": "case-draft-to-in-review", "group": "Delivery discrepancies", "title": "Time to submit a supplier discrepancy", "from": "draft", "to": "in_review", "source": caseHistory},

  {"key": "case-in-review-to-accepted", "group": "Delivery discrepancies", "title": "Time to approve a discrepancy remedy", "from": "in_review", "to": "accepted", "source": caseHistory},

  {"key": "case-accepted-to-resolved", "group": "Delivery discrepancies", "title": "Time to complete an approved supplier remedy", "from": "accepted", "to": "resolved", "source": caseHistory},

  {"key": "case-accepted-open", "group": "Delivery discrepancies", "title": "Approved supplier remedies awaiting resolution", "from": "accepted", "to": null, "source": caseHistory},

  {"key": "case-in-review-open", "group": "Delivery discrepancies", "title": "Discrepancy remedies awaiting approval", "from": "in_review", "to": null, "source": caseHistory},

  {"key": "plan-draft-to-in-review", "group": "Crew scheduling", "title": "Time to submit a crew plan", "from": "draft", "to": "in_review", "source": planHistory},

  {"key": "plan-in-review-to-approved", "group": "Crew scheduling", "title": "Time to approve a crew plan", "from": "in_review", "to": "approved", "source": planHistory},

  {"key": "plan-in-review-to-draft", "group": "Crew scheduling", "title": "Crew plans returned for revision", "from": "in_review", "to": "draft", "source": planHistory},

  {"key": "plan-in-review-open", "group": "Crew scheduling", "title": "Crew plans awaiting scheduling approval", "from": "in_review", "to": null, "source": planHistory},

  {"key": "field-draft-to-in-review", "group": "Daily field reporting", "title": "Time to submit daily field records", "from": "draft", "to": "in_review", "source": fieldHistory},

  {"key": "field-in-review-to-accepted", "group": "Daily field reporting", "title": "Time to accept crew production records", "from": "in_review", "to": "accepted", "source": fieldHistory},

  {"key": "field-in-review-to-draft", "group": "Daily field reporting", "title": "Daily reports returned to the field", "from": "in_review", "to": "draft", "source": fieldHistory},

  {"key": "field-draft-open", "group": "Daily field reporting", "title": "Daily field reports awaiting submission", "from": "draft", "to": null, "source": fieldHistory},

  {"key": "field-in-review-open", "group": "Daily field reporting", "title": "Daily field reports awaiting supervisor review", "from": "in_review", "to": null, "source": fieldHistory},

  {"key": "progress-draft-to-in-review", "group": "Installed progress", "title": "Time to submit an installed progress review", "from": "draft", "to": "in_review", "source": progressHistory},

  {"key": "progress-in-review-to-accepted", "group": "Installed progress", "title": "Time to verify installed progress", "from": "in_review", "to": "accepted", "source": progressHistory},

  {"key": "progress-in-review-to-draft", "group": "Installed progress", "title": "Progress reviews returned for measurement corrections", "from": "in_review", "to": "draft", "source": progressHistory},

  {"key": "progress-in-review-open", "group": "Installed progress", "title": "Installed progress awaiting verification", "from": "in_review", "to": null, "source": progressHistory},

  {"key": "punch-draft-to-in-review", "group": "Punch items", "title": "Time to submit punch item evidence", "from": "draft", "to": "in_review", "source": punchHistory},

  {"key": "punch-in-review-to-accepted", "group": "Punch items", "title": "Time to accept punch item evidence", "from": "in_review", "to": "accepted", "source": punchHistory},

  {"key": "punch-in-review-to-draft", "group": "Punch items", "title": "Punch evidence returned for correction", "from": "in_review", "to": "draft", "source": punchHistory},

  {"key": "punch-in-review-open", "group": "Punch items", "title": "Punch evidence awaiting a reviewer", "from": "in_review", "to": null, "source": punchHistory},

  {"key": "closeout-draft-to-in-review", "group": "Job closeout", "title": "Time to assemble a job closeout", "from": "draft", "to": "in_review", "source": closeoutHistory},

  {"key": "closeout-in-review-to-accepted", "group": "Job closeout", "title": "Time to accept a job closeout packet", "from": "in_review", "to": "accepted", "source": closeoutHistory},

  {"key": "closeout-in-review-to-draft", "group": "Job closeout", "title": "Closeout packets returned for missing support", "from": "in_review", "to": "draft", "source": closeoutHistory},

  {"key": "closeout-draft-open", "group": "Job closeout", "title": "Unsubmitted closeout packets", "from": "draft", "to": null, "source": closeoutHistory},

  {"key": "closeout-in-review-open", "group": "Job closeout", "title": "Closeouts awaiting independent review", "from": "in_review", "to": null, "source": closeoutHistory},

  {"key": "source-draft-to-in-review", "group": "Job-cost evidence", "title": "Time to submit a job-cost source", "from": "draft", "to": "in_review", "source": sourceHistory},

  {"key": "source-in-review-to-accepted", "group": "Job-cost evidence", "title": "Time to verify a job-cost source", "from": "in_review", "to": "accepted", "source": sourceHistory},

  {"key": "source-in-review-to-draft", "group": "Job-cost evidence", "title": "Job-cost sources returned for correction", "from": "in_review", "to": "draft", "source": sourceHistory},

  {"key": "source-in-review-open", "group": "Job-cost evidence", "title": "Job-cost sources waiting for verification", "from": "in_review", "to": null, "source": sourceHistory},

  {"key": "source-draft-open", "group": "Job-cost evidence", "title": "Job-cost evidence awaiting submission", "from": "draft", "to": null, "source": sourceHistory},

  {"key": "allocation-draft-to-in-review", "group": "Job-cost allocation", "title": "Time to submit a job-cost allocation", "from": "draft", "to": "in_review", "source": allocationHistory},

  {"key": "allocation-in-review-to-accepted", "group": "Job-cost allocation", "title": "Time to approve cost coding", "from": "in_review", "to": "accepted", "source": allocationHistory},

  {"key": "allocation-in-review-to-draft", "group": "Job-cost allocation", "title": "Cost allocations returned for recoding", "from": "in_review", "to": "draft", "source": allocationHistory},

  {"key": "allocation-in-review-open", "group": "Job-cost allocation", "title": "Cost allocations awaiting approval", "from": "in_review", "to": null, "source": allocationHistory},

  {"key": "change-draft-to-in-review", "group": "Job-cost changes", "title": "Time to submit a cost change", "from": "draft", "to": "in_review", "source": changeHistory},

  {"key": "change-in-review-to-accepted", "group": "Job-cost changes", "title": "Time to approve a cost change", "from": "in_review", "to": "accepted", "source": changeHistory},

  {"key": "change-in-review-to-draft", "group": "Job-cost changes", "title": "Cost changes returned for clarification", "from": "in_review", "to": "draft", "source": changeHistory},

  {"key": "change-in-review-open", "group": "Job-cost changes", "title": "Cost changes awaiting review", "from": "in_review", "to": null, "source": changeHistory},

  {"key": "variance-draft-to-in-review", "group": "Job-cost variance", "title": "Time to submit a variance explanation", "from": "draft", "to": "in_review", "source": varianceHistory},

  {"key": "variance-in-review-to-accepted", "group": "Job-cost variance", "title": "Time to clear a variance explanation", "from": "in_review", "to": "accepted", "source": varianceHistory},

  {"key": "variance-in-review-to-draft", "group": "Job-cost variance", "title": "Variance explanations returned to the preparer", "from": "in_review", "to": "draft", "source": varianceHistory},

  {"key": "variance-in-review-open", "group": "Job-cost variance", "title": "Cost variances awaiting reviewer action", "from": "in_review", "to": null, "source": varianceHistory},

  {"key": "variance-draft-open", "group": "Job-cost variance", "title": "Variance explanations still in preparation", "from": "draft", "to": null, "source": varianceHistory},

  {"key": "match-draft-to-in-review", "group": "Supplier cost matching", "title": "Time to submit an invoice match", "from": "draft", "to": "in_review", "source": matchHistory},

  {"key": "match-in-review-to-accepted", "group": "Supplier cost matching", "title": "Time to approve a supplier invoice match", "from": "in_review", "to": "accepted", "source": matchHistory},

  {"key": "match-in-review-to-draft", "group": "Supplier cost matching", "title": "Invoice matches returned for reconciliation", "from": "in_review", "to": "draft", "source": matchHistory},

  {"key": "match-in-review-open", "group": "Supplier cost matching", "title": "Invoice matches awaiting review", "from": "in_review", "to": null, "source": matchHistory},

  {"key": "package-draft-to-in-review", "group": "Accounting handoff", "title": "Time to assemble an accounting handoff", "from": "draft", "to": "in_review", "source": packageHistory},

  {"key": "package-in-review-to-accepted", "group": "Accounting handoff", "title": "Time to accept an accounting handoff", "from": "in_review", "to": "accepted", "source": packageHistory},

  {"key": "package-in-review-to-draft", "group": "Accounting handoff", "title": "Accounting handoffs returned for correction", "from": "in_review", "to": "draft", "source": packageHistory},

  {"key": "package-draft-open", "group": "Accounting handoff", "title": "Accounting handoffs awaiting submission", "from": "draft", "to": null, "source": packageHistory},

  {"key": "package-in-review-open", "group": "Accounting handoff", "title": "Accounting handoffs awaiting acceptance", "from": "in_review", "to": null, "source": packageHistory},
];
