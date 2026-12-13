import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIB Weekly outcomes \u00b7 Time to assemble a job closeout", async () => {
  await checkWeekOutcomes("closeout-draft-to-in-review", "draft", "in_review");
});
