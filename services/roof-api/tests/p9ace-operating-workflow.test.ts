import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACE Weekly observations \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkWeekStays("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
