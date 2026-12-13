import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIF Weekly outcomes \u00b7 Closeouts awaiting independent review", async () => {
  await checkWeekOutcomes("closeout-in-review-open", "in_review", null);
});
