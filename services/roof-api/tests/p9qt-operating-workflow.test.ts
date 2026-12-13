import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QT Time target review \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkTimeTarget("inspection-scheduled-to-cancelled", "scheduled", "cancelled");
});
