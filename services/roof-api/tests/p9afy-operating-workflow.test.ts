import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AFY Weekly outcomes \u00b7 Completed inspections reopened", async () => {
  await checkWeekOutcomes("inspection-completed-to-in-progress", "completed", "in_progress");
});
