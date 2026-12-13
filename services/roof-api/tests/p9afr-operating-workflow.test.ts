import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFR Weekly outcomes \u00b7 Time to prepare a proposal for review", async () => {
  await checkWeekOutcomes("proposal-draft-to-in-review", "draft", "in_review");
});
