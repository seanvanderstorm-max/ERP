import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHZ Weekly outcomes \u00b7 Punch evidence returned for correction", async () => {
  await checkWeekOutcomes("punch-in-review-to-draft", "in_review", "draft");
});
