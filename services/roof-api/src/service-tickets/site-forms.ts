import type {ServiceForm} from './forms.js';

export const siteForms:ServiceForm[] = [
  {
    kind: "access",
    title: "Site access instructions",
    fields: [
      {key: "entry", label: "Designated entry point", type: "text", required: true},
      {key: "contact", label: "Arrival contact", type: "text", required: true},
      {key: "parking", label: "Parking and staging location", type: "text", required: true},
      {key: "instructions", label: "Arrival instructions", type: "textarea", required: true},
    ],
  },
  {
    kind: "leak",
    title: "Leak location report",
    fields: [
      {key: "roofArea", label: "Roof area", type: "text", required: true},
      {key: "inside", label: "Interior location", type: "text", required: true},
      {key: "pattern", label: "Reported leak pattern", type: "choice", required: true, options: ["During rain", "After rain", "Continuous", "Intermittent", "Unknown"]},
      {key: "observedOn", label: "Reported observation date", type: "date", required: true, datePolicy: "observed"},
      {key: "details", label: "Reported symptoms", type: "textarea", required: true},
    ],
  },
  {
    kind: "exterior",
    title: "Exterior inspection findings",
    fields: [
      {key: "inspectedOn", label: "Exterior inspection date", type: "date", required: true, datePolicy: "observed"},
      {key: "area", label: "Area examined", type: "text", required: true},
      {key: "condition", label: "Observed condition", type: "choice", required: true, options: ["Issue observed", "No visible issue", "Inspection limited"]},
      {key: "finding", label: "Exterior findings", type: "textarea", required: true},
    ],
  },
  {
    kind: "interior",
    title: "Interior inspection findings",
    fields: [
      {key: "inspectedOn", label: "Interior inspection date", type: "date", required: true, datePolicy: "observed"},
      {key: "room", label: "Room or area", type: "text", required: true},
      {key: "condition", label: "Moisture observation", type: "choice", required: true, options: ["Active moisture", "Dry staining", "No moisture observed", "Access limited"]},
      {key: "finding", label: "Interior findings", type: "textarea", required: true},
    ],
  },
  {
    kind: "temporary",
    title: "Temporary protection",
    fields: [
      {key: "installedOn", label: "Protection date", type: "date", required: true, datePolicy: "observed"},
      {key: "measure", label: "Temporary measure", type: "choice", required: true, options: ["Covering", "Temporary seal", "Other protection"]},
      {key: "location", label: "Protected area", type: "text", required: true},
      {key: "inspectionOn", label: "Reinspection date", type: "date", required: true},
      {key: "note", label: "Work performed", type: "textarea", required: true},
    ],
    validate(values) {
      if (values.inspectionOn && String(values.inspectionOn) < String(values.installedOn)) return 'Reinspection must be on or after installation.';
    },
  },
];
