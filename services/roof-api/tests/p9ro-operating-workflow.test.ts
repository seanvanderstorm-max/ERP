import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RO Time target review \u00b7 Purchase orders waiting for review", async () => {
  await checkTimeTarget("order-in-review-open", "in_review", null);
});
