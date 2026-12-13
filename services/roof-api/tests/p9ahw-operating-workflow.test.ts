import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHW Weekly outcomes \u00b7 Installed progress awaiting verification", async () => {
  await checkWeekOutcomes("progress-in-review-open", "in_review", null);
});
