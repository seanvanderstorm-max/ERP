import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MV Weekly comparison \u00b7 Time from scheduling to first inspection work", async () => {
  await checkOperatingWeeks("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
