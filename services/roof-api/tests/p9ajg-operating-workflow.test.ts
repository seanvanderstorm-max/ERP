import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AJG Weekly outcomes \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkWeekOutcomes("package-in-review-open", "in_review", null);
});
