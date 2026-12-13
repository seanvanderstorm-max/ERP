import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHP Weekly outcomes \u00b7 Time to accept crew production records", async () => {
  await checkWeekOutcomes("field-in-review-to-accepted", "in_review", "accepted");
});
