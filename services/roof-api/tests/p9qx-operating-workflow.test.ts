import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QX Time target review \u00b7 Time to first recorded proposal view", async () => {
  await checkTimeTarget("delivery-sent-to-viewed", "sent", "viewed");
});
