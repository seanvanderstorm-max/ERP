import {agreementProgramActions} from './agreement-program.js';
import {warrantyProgramActions} from './warranty-program.js';
import {visitsActions} from './visits.js';
import {agreementsActions} from './agreements.js';
import {warrantyActions} from './warranty.js';
import {operatingSectionActions} from './operating-service-forms.js';
import {sectionServiceActions} from './section-service.js';
import {roofSystemActions} from './roof-system.js';
import type {SectionForm} from './forms.js';

export const sectionActions:SectionForm[]=[
  ...roofSystemActions,
  ...sectionServiceActions,
  ...operatingSectionActions,
  ...warrantyActions,
  ...agreementsActions,
  ...visitsActions,
  ...warrantyProgramActions,
  ...agreementProgramActions,
];
