import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGQ Weekly outcomes \u00b7 Unrecovered takeoff failures", async () => {
  await checkWeekOutcomes("takeoff-failed-open", "failed", null);
});
