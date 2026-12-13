import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QR Time target review \u00b7 Time from first field findings to completion", async () => {
  await checkTimeTarget("inspection-in-progress-to-completed", "in_progress", "completed");
});
