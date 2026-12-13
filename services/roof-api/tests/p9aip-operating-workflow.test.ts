import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIP Weekly outcomes \u00b7 Time to submit a cost change", async () => {
  await checkWeekOutcomes("change-draft-to-in-review", "draft", "in_review");
});
