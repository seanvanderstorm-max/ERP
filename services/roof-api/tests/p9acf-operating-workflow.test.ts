import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACF Weekly observations \u00b7 Inspections with unfinished findings", async () => {
  await checkWeekStays("inspection-in-progress-open", "in_progress", null);
});
