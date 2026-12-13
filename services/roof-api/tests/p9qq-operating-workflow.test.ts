import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QQ Time target review \u00b7 Time from scheduling to first inspection work", async () => {
  await checkTimeTarget("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
