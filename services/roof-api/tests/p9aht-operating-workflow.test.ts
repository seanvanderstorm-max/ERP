import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHT Weekly outcomes \u00b7 Time to submit an installed progress review", async () => {
  await checkWeekOutcomes("progress-draft-to-in-review", "draft", "in_review");
});
