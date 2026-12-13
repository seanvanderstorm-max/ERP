import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MW Weekly comparison \u00b7 Time from first field findings to completion", async () => {
  await checkOperatingWeeks("inspection-in-progress-to-completed", "in_progress", "completed");
});
