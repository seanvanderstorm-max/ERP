import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACB Weekly observations \u00b7 Time from scheduling to first inspection work", async () => {
  await checkWeekStays("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
