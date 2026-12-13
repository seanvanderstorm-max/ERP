import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MZ Weekly comparison \u00b7 Inspections with unfinished findings", async () => {
  await checkOperatingWeeks("inspection-in-progress-open", "in_progress", null);
});
