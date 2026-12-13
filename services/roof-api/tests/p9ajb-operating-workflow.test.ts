import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AJB Weekly outcomes \u00b7 Invoice matches awaiting review", async () => {
  await checkWeekOutcomes("match-in-review-open", "in_review", null);
});
