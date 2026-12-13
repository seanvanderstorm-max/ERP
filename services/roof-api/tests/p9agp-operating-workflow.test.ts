import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGP Weekly outcomes \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkWeekOutcomes("takeoff-review-ready-open", "review_ready", null);
});
