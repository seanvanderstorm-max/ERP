import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIG Weekly outcomes \u00b7 Time to submit a job-cost source", async () => {
  await checkWeekOutcomes("source-draft-to-in-review", "draft", "in_review");
});
