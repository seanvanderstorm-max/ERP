import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AIW Weekly outcomes \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkWeekOutcomes("variance-in-review-open", "in_review", null);
});
