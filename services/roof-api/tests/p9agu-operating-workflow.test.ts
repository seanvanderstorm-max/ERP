import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGU Weekly outcomes \u00b7 Purchase orders waiting for review", async () => {
  await checkWeekOutcomes("order-in-review-open", "in_review", null);
});
