import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MY Weekly comparison \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkOperatingWeeks("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
