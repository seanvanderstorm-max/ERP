import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFZ Weekly outcomes \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkWeekOutcomes("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
