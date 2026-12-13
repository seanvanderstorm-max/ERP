import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACC Weekly observations \u00b7 Time from first field findings to completion", async () => {
  await checkWeekStays("inspection-in-progress-to-completed", "in_progress", "completed");
});
