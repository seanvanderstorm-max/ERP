import {billingReviewForms} from './billing-review.js';
import {fixedAllocations} from './fixed-allocation.js';
import {chargesForms} from './charges.js';
import {serviceCostsForms} from './service-costs.js';
import type {CommercialForm} from './forms.js';

export const additionalForms:CommercialForm[]=[...serviceCostsForms, ...chargesForms, ...fixedAllocations, ...billingReviewForms,];
