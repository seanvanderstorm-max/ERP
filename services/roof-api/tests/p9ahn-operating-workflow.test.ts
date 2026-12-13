import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHN Weekly outcomes \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkWeekOutcomes("plan-in-review-open", "in_review", null);
});
