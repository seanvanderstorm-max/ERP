import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHY Weekly outcomes \u00b7 Time to accept punch item evidence", async () => {
  await checkWeekOutcomes("punch-in-review-to-accepted", "in_review", "accepted");
});
