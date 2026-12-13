import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AII Weekly outcomes \u00b7 Job-cost sources returned for correction", async () => {
  await checkWeekOutcomes("source-in-review-to-draft", "in_review", "draft");
});
