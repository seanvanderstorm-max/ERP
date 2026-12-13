import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QZ Time target review \u00b7 Viewed proposals declined", async () => {
  await checkTimeTarget("delivery-viewed-to-declined", "viewed", "declined");
});
