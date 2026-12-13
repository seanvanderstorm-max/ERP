import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHA Weekly outcomes \u00b7 Time to submit a material receipt", async () => {
  await checkWeekOutcomes("receipt-draft-to-in-review", "draft", "in_review");
});
