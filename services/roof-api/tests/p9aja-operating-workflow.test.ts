import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AJA Weekly outcomes \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkWeekOutcomes("match-in-review-to-draft", "in_review", "draft");
});
