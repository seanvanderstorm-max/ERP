import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGO Weekly outcomes \u00b7 Takeoff processing failures after intake", async () => {
  await checkWeekOutcomes("takeoff-intake-to-failed", "intake", "failed");
});
