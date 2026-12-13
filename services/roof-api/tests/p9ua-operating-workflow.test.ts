import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9UA Time target review \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkTimeTarget("package-in-review-open", "in_review", null);
});
