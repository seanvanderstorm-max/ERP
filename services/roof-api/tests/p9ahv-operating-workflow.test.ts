import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHV Weekly outcomes \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkWeekOutcomes("progress-in-review-to-draft", "in_review", "draft");
});
