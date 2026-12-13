import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RK Time target review \u00b7 Unrecovered takeoff failures", async () => {
  await checkTimeTarget("takeoff-failed-open", "failed", null);
});
