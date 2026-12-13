import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QY Time target review \u00b7 Time from proposal view to signature", async () => {
  await checkTimeTarget("delivery-viewed-to-executed", "viewed", "executed");
});
