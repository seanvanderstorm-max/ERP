import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RB Time target review \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkTimeTarget("delivery-viewed-open", "viewed", null);
});
