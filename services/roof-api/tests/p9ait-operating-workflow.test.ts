import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIT Weekly outcomes \u00b7 Time to submit a variance explanation", async () => {
  await checkWeekOutcomes("variance-draft-to-in-review", "draft", "in_review");
});
