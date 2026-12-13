import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RL Time target review \u00b7 Time to submit a purchase order", async () => {
  await checkTimeTarget("order-draft-to-in-review", "draft", "in_review");
});
