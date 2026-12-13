import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QU Time target review \u00b7 Inspections with unfinished findings", async () => {
  await checkTimeTarget("inspection-in-progress-open", "in_progress", null);
});
