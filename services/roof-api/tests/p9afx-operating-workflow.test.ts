import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFX Weekly outcomes \u00b7 Time from first field findings to completion", async () => {
  await checkWeekOutcomes("inspection-in-progress-to-completed", "in_progress", "completed");
});
