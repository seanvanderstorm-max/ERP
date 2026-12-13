import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFV Weekly outcomes \u00b7 Proposals awaiting a reviewer", async () => {
  await checkWeekOutcomes("proposal-in-review-open", "in_review", null);
});
