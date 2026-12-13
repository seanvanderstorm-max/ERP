import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGH Weekly outcomes \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkWeekOutcomes("delivery-viewed-open", "viewed", null);
});
