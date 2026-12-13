import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIS Weekly outcomes \u00b7 Cost changes awaiting review", async () => {
  await checkWeekOutcomes("change-in-review-open", "in_review", null);
});
