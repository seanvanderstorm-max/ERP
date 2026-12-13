import {retirementWarrantyProblem} from './warranty-claims.js';
import type {SectionForm} from './forms.js';

export const roofSystemActions:SectionForm[] = [
  {
    kind: "installation",
    title: "Record installation history",
    group: "Roof system",
    fields: [
      {key: "basis", label: "Installation date basis", type: "choice", required: true, options: ["Owner reported", "Documented", "Unknown"]},
      {key: "installedOn", label: "Installation date", type: "date", required: false, datePolicy: "observed"},
      {key: "source", label: "Information source", type: "text", required: true},
      {key: "detail", label: "Installation history", type: "textarea", required: false},
    ],
    validate(values) {
      if (values.basis === 'Unknown' && values.installedOn) return 'Leave the installation date empty when it is unknown.';
      if (values.basis !== 'Unknown' && !values.installedOn) return 'Enter the reported or documented installation date.';
    },
  },
  {
    kind: "installed_product",
    title: "Identify installed roofing products",
    group: "Roof system",
    requires: ["installation"],
    fields: [
      {key: "installation", label: "Section installation entry", type: "event-reference", required: true, referenceKind: "installation"},
      {key: "component", label: "Installed component", type: "choice", required: true, options: ["Roof covering", "Insulation", "Flashing", "Coating", "Other"]},
      {key: "manufacturer", label: "Reported manufacturer", type: "text", required: true},
      {key: "product", label: "Product designation", type: "text", required: true},
      {key: "lot", label: "Lot or batch reference", type: "text", required: false},
      {key: "source", label: "Product evidence reference", type: "text", required: true},
    ],
    validate(values, history) {
      if (history.some(e => e.kind === 'installed_product' && e.values.installation === values.installation && e.values.component === values.component && String(e.values.manufacturer).toLowerCase() === String(values.manufacturer).toLowerCase() && String(e.values.product).toLowerCase() === String(values.product).toLowerCase() && String(e.values.lot ?? '').toLowerCase() === String(values.lot ?? '').toLowerCase() && String(e.values.source).toLowerCase() === String(values.source).toLowerCase())) return 'This product and its evidence are already on the section.';
    },
  },
  {
    kind: "roof_assembly",
    title: "Record observed roof assembly",
    group: "Roof system",
    fields: [
      {key: "method", label: "Source of assembly details", type: "choice", required: true, options: ["Core sample", "Construction record", "Visual observation", "Inaccessible"]},
      {key: "substrate", label: "Substrate or unknown", type: "text", required: true},
      {key: "layers", label: "Observed roofing layers", type: "integer", required: false, min: 1, max: 20},
      {key: "observedOn", label: "Observation date", type: "date", required: true, datePolicy: "observed"},
      {key: "evidence", label: "Location and supporting evidence", type: "textarea", required: true},
    ],
    validate(values) {
      if (values.method === 'Inaccessible' && values.layers !== undefined) return 'Leave the layer count unknown for an inaccessible assembly.';
    },
  },
  {
    kind: "condition_review",
    title: "Set the section’s inspection cycle",
    group: "Roof system",
    requires: ["section_inspection"],
    fields: [
      {key: "inspection", label: "Section inspection", type: "event-reference", required: true, referenceKind: "section_inspection"},
      {key: "reviewedOn", label: "Review date", type: "date", required: true, datePolicy: "observed"},
      {key: "reviewer", label: "Qualified reviewer", type: "text", required: true},
      {key: "condition", label: "Observed condition", type: "choice", required: true, options: ["Routine monitoring", "Watch condition", "Priority review", "Unknown"]},
      {key: "basis", label: "Observed basis and limitations", type: "textarea", required: true},
      {key: "nextOn", label: "Next section inspection", type: "date", required: true},
    ],
    validate(values, history) {
      const inspection = history.find(e => e.id === values.inspection)!;
      if (String(values.reviewedOn) < String(inspection.values.inspectedOn)) return "The review cannot precede its inspection.";
      if (inspection.values.extent === 'Inaccessible' && values.condition !== 'Unknown') return 'An inaccessible inspection cannot establish section condition.';
      if (String(values.nextOn) <= String(values.reviewedOn)) return 'Set the next section inspection after the review date.';
    },
  },
  {
    kind: "retire",
    title: "Retire a roof section and preserve its history",
    group: "Roof system",
    fields: [
      {key: "retiredOn", label: "Retirement date", type: "date", required: true, datePolicy: "observed"},
      {key: "reason", label: "Retirement reason", type: "choice", required: true, options: ["Roof system replaced", "Section removed", "Record duplicated"]},
      {key: "source", label: "Supporting reference", type: "text", required: true},
      {key: "detail", label: "Retirement details and successor reference if known", type: "textarea", required: true},
      {key:'warrantyDisposition',label:'Open warranty work at retirement',type:'choice',required:false,options:['Accepted transfer','Authorized withdrawal']},
      {key:'warrantyEffectiveOn',label:'Transfer acceptance or withdrawal date',type:'date',datePolicy:'observed',required:false},
      {key:'warrantyAuthority',label:'Person accepting the transfer or authorizing withdrawal',type:'text',required:false},
      {key:'warrantyDestination',label:'Receiving desk and case reference for a transfer',type:'text',required:false},
      {key:'warrantyEvidence',label:'Acceptance or withdrawal evidence reference',type:'text',required:false},
      {key:'warrantyReason',label:'Outstanding warranty work and retirement disposition',type:'textarea',required:false},
    ],
    validate(values, history) {
      if (history.some(e => e.kind === 'retire')) return 'This section has already been retired.';
      if (history.some(e => e.kind === 'installation' && e.values.installedOn && String(e.values.installedOn) > String(values.retiredOn))) return 'Retirement cannot precede the documented installation.';
      const observedDates = ['observedOn','inspectedOn','completedOn','checkedOn','submittedOn','respondedOn','receivedOn','servicedOn','reviewedOn','endedOn','closedOn','decidedOn','requestedOn','deliveredOn','investigatedOn','plannedOn','contactedOn','verifiedOn','recordedOn'];
      if (history.some(e => observedDates.some(key => e.values[key] && String(e.values[key]) > String(values.retiredOn)))) return 'The section has observed work or decisions after this retirement date.';
      const visits = history.filter(e => e.kind === 'visit_due' && (true));
      const open = visits.some(v => !history.some(e => ['visit_done','visit_missed'].includes(e.kind) && e.values.visit === v.id));
      if (open) return "Resolve outstanding service visits before retiring the section.";
      const unresolved = history.some(e => e.kind === 'visit_followup' && !history.some(c => c.kind === 'followup_close' && c.values.followup === e.id));
      if (unresolved) return 'Resolve outstanding maintenance follow-ups before retiring the section.';
      const openFinding = history.some(f => f.kind === 'section_finding' && f.values.action === 'Corrective work' && !history.filter(r => r.kind === 'section_repair' && r.values.finding === f.id).some(r => history.findLast(q => q.kind === 'repair_verification' && q.values.repair === r.id)?.values.outcome === 'Verified'));
      if (openFinding) return 'Resolve and verify outstanding corrective findings before retiring the section.';
      const openClaim = history.some(c => {
        if (c.kind !== 'coverage_claim') return false;
        const response = history.findLast(e => e.kind === 'coverage_response' && e.values.claim === c.id);
        return !response || !['Accepted','Partially accepted','Denied'].includes(String(response.values.decision));
      });
      const warrantyIssue=retirementWarrantyProblem(values,history,openClaim);if(warrantyIssue)return warrantyIssue;
      const pendingBilling=history.some(delivery=>{
        if(delivery.kind!=='milestone_evidence')return false;
        if(history.findLast(e=>e.kind==='milestone_evidence'&&e.values.milestone===delivery.values.milestone)?.id!==delivery.id)return false;
        const reply=history.findLast(e=>e.kind==='milestone_receipt'&&e.values.delivery===delivery.id);
        return !reply||reply.values.outcome==='Returned';
      });
      if(pendingBilling)return 'Resolve the outstanding controller response or returned billing evidence before retiring the section.';
      if(history.some(e=>e.kind==='milestone_evidence'&&String(e.values.deliveredOn)>String(values.retiredOn)))return 'Retirement cannot precede a billing evidence delivery.';
      if(history.some(e=>e.kind==='visit_exception'&&!history.some(r=>r.kind==='visit_exception_resolution'&&r.values.exception===e.id)))return 'Resolve assigned visit exceptions before retiring the section.';
      if(history.some(e=>e.kind==='visit_exception_resolution'&&String(e.values.resolvedOn)>String(values.retiredOn)))return 'Retirement cannot precede a site exception resolution.';
      const active = history.some(d => d.kind === 'agreement_draft' && history.some(e => e.kind === 'agreement_start' && e.values.agreement === d.id) && !history.some(e => e.kind === 'agreement_end' && e.values.agreement === d.id));
      if (active) return 'End the section maintenance agreements before retiring this section.';
    },
  },
];
