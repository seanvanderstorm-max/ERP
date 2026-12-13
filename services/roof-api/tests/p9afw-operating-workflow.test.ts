import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFW Weekly outcomes \u00b7 Time from scheduling to first inspection work", async () => {
  await checkWeekOutcomes("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
