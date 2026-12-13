import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGE Weekly outcomes \u00b7 Time from proposal view to signature", async () => {
  await checkWeekOutcomes("delivery-viewed-to-executed", "viewed", "executed");
});
