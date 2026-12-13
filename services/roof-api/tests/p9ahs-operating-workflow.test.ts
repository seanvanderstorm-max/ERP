import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHS Weekly outcomes \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkWeekOutcomes("field-in-review-open", "in_review", null);
});
