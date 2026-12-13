import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFO Weekly outcomes \u00b7 Estimate reviews returned for changes", async () => {
  await checkWeekOutcomes("estimate-in-review-to-draft", "in_review", "draft");
});
