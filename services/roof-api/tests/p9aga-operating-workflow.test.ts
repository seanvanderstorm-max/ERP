import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AGA Weekly outcomes \u00b7 Inspections with unfinished findings", async () => {
  await checkWeekOutcomes("inspection-in-progress-open", "in_progress", null);
});
