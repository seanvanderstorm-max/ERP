import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIY Weekly outcomes \u00b7 Time to submit an invoice match", async () => {
  await checkWeekOutcomes("match-draft-to-in-review", "draft", "in_review");
});
