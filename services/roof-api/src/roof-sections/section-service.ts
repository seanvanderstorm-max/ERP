import type {SectionForm} from './forms.js';

export const sectionServiceActions:SectionForm[] = [
  {
    kind: "service_link",
    title: "Link a service ticket to the roof section",
    group: "Inspection and repairs",
    fields: [
      {key: "ticket", label: "Service ticket", type: "ticket-reference", required: true},
      {key: "relationship", label: "Service activity", type: "choice", required: true, options: ["Inspection", "Leak investigation", "Repair", "Maintenance", "Warranty"]},
      {key: "reason", label: "Reason for linking this section", type: "text", required: true},
    ],
    validate(values, history) {
      if (history.some(e => e.kind === 'service_link' && e.values.ticket === values.ticket)) return 'This ticket is already linked to the section.';
    },
  },
  {
    kind: "section_inspection",
    title: "Record a section inspection",
    group: "Inspection and repairs",
    fields: [
      {key: "method", label: "Inspection method", type: "choice", required: true, options: ["On-roof visual", "Ground observation", "Interior observation", "Document review"]},
      {key: "extent", label: "Inspection extent", type: "choice", required: true, options: ["Fully inspected", "Partially inspected", "Inaccessible"]},
      {key: "inspector", label: "Inspector", type: "text", required: true},
      {key: "inspectedOn", label: "Inspection date", type: "date", required: true, datePolicy: "observed"},
      {key: "observations", label: "Observed condition", type: "textarea", required: true},
      {key: "limitations", label: "Uninspected areas and limitations", type: "textarea", required: false},
    ],
    validate(values) {
      if (values.extent !== 'Fully inspected' && !values.limitations) return 'Identify the areas that were not inspected.';
    },
  },
  {
    kind: "section_finding",
    title: "Track a defect from a section inspection",
    group: "Inspection and repairs",
    requires: ["section_inspection"],
    fields: [
      {key: "inspection", label: "Section inspection", type: "event-reference", required: true, referenceKind: "section_inspection"},
      {key: "category", label: "Condition type", type: "choice", required: true, options: ["Leak", "Drainage", "Membrane", "Flashing", "Penetration", "Other"]},
      {key: "location", label: "Location on the section", type: "text", required: true},
      {key: "finding", label: "Observed condition", type: "textarea", required: true},
      {key: "action", label: "Recommended action", type: "choice", required: true, options: ["Monitor", "Corrective work", "Document only"]},
      {key: "followUpOn", label: "Follow-up date", type: "date", required: false},
    ],
    validate(values, history) {
      const inspection = history.find(e => e.id === values.inspection)!;
      if (inspection.values.extent === 'Inaccessible') return 'A finding requires an inspected area.';
      if (values.action === 'Corrective work' && !values.followUpOn) return 'Set the next follow-up date for the corrective work.';
      if (values.followUpOn && String(values.followUpOn) < String(inspection.values.inspectedOn)) return 'Follow-up cannot precede the inspection.';
    },
  },
  {
    kind: "section_repair",
    title: "Record a repair against a finding and a service ticket",
    group: "Inspection and repairs",
    requires: ["section_finding", "service_link"],
    fields: [
      {key: "finding", label: "Section finding", type: "event-reference", required: true, referenceKind: "section_finding"},
      {key: "service", label: "Linked service ticket", type: "event-reference", required: true, referenceKind: "service_link"},
      {key: "completedOn", label: "Repair date", type: "date", required: true, datePolicy: "observed"},
      {key: "technician", label: "Technician", type: "text", required: true},
      {key: "work", label: "Repair performed", type: "textarea", required: true},
    ],
    validate(values, history) {
      const finding = history.find(e => e.id === values.finding)!;
      const inspection = history.find(e => e.id === finding.values.inspection)!;
      if (String(values.completedOn) < String(inspection.values.inspectedOn)) return "Repair must be on or after the inspection.";
      if (history.some(e => e.kind === 'section_repair' && e.values.finding === values.finding && e.values.service === values.service && e.values.completedOn === values.completedOn && e.values.work === values.work)) return 'This repair has already been recorded for this ticket and finding.';
    },
  },
  {
    kind: "repair_verification",
    title: "Verify the section repair",
    group: "Inspection and repairs",
    requires: ["section_repair"],
    fields: [
      {key: "repair", label: "Section repair", type: "event-reference", required: true, referenceKind: "section_repair"},
      {key: "checkedOn", label: "Verification date", type: "date", required: true, datePolicy: "observed"},
      {key: "reviewer", label: "Reviewer", type: "text", required: true},
      {key: "method", label: "Verification method", type: "text", required: true},
      {key: "outcome", label: "Verification result", type: "choice", required: true, options: ["Verified", "Further repair needed", "Unable to verify"]},
      {key: "nextAction", label: "Next action", type: "textarea", required: false},
      {key: "followUpOn", label: "Follow-up date", type: "date", required: false},
    ],
    validate(values, history) {
      const repair = history.find(e => e.id === values.repair)!;
      if (String(values.checkedOn) < String(repair.values.completedOn)) return "Verification cannot precede the repair.";
      if (values.outcome !== 'Verified' && (!values.nextAction || !values.followUpOn)) return 'Record the next action and due date for an unresolved verification.';
      if (values.followUpOn && values.checkedOn && String(values.followUpOn) < String(values.checkedOn)) return "Follow-up cannot precede verification.";
    },
  },
  {
    kind: "drainage_service",
    title: "Record drainage component maintenance",
    group: "Inspection and repairs",
    requires: ["section_inspection"],
    fields: [
      {key: "inspection", label: "Section inspection", type: "event-reference", required: true, referenceKind: "section_inspection"},
      {key: "component", label: "Drainage component", type: "choice", required: true, options: ["Internal drain", "Scupper", "Gutter", "Downspout", "Other"]},
      {key: "location", label: "Component location", type: "text", required: true},
      {key: "servicedOn", label: "Service date", type: "date", required: true, datePolicy: "observed"},
      {key: "result", label: "Drainage after service", type: "choice", required: true, options: ["Flow observed", "Restricted", "Unassessed"]},
      {key: "work", label: "Work and observation", type: "textarea", required: true},
      {key: "dueOn", label: "Further inspection due", type: "date", required: false},
    ],
    validate(values, history) {
      const inspection = history.find(e => e.id === values.inspection)!;
      if (String(values.servicedOn) < String(inspection.values.inspectedOn)) return "Drainage service cannot precede the inspection.";
      if (values.result !== 'Flow observed' && !values.dueOn) return 'Set a follow-up for restricted or unassessed drainage.';
      if (values.dueOn && values.servicedOn && String(values.dueOn) < String(values.servicedOn)) return "Follow-up cannot precede the service date.";
    },
  },
];
