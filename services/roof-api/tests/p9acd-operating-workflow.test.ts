import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACD Weekly observations \u00b7 Completed inspections reopened", async () => {
  await checkWeekStays("inspection-completed-to-in-progress", "completed", "in_progress");
});
