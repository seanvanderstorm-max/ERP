import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHO Weekly outcomes \u00b7 Time to submit daily field records", async () => {
  await checkWeekOutcomes("field-draft-to-in-review", "draft", "in_review");
});
