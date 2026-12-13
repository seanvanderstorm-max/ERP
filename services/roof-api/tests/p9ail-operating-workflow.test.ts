import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIL Weekly outcomes \u00b7 Time to submit a job-cost allocation", async () => {
  await checkWeekOutcomes("allocation-draft-to-in-review", "draft", "in_review");
});
