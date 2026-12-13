import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QS Time target review \u00b7 Completed inspections reopened", async () => {
  await checkTimeTarget("inspection-completed-to-in-progress", "completed", "in_progress");
});
