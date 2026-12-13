import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFM Weekly outcomes \u00b7 Time to submit an estimate", async () => {
  await checkWeekOutcomes("estimate-draft-to-in-review", "draft", "in_review");
});
