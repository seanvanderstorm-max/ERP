import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHK Weekly outcomes \u00b7 Time to submit a crew plan", async () => {
  await checkWeekOutcomes("plan-draft-to-in-review", "draft", "in_review");
});
