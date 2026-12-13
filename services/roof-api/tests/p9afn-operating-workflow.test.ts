import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFN Weekly outcomes \u00b7 Time to approve a submitted estimate", async () => {
  await checkWeekOutcomes("estimate-in-review-to-approved", "in_review", "approved");
});
