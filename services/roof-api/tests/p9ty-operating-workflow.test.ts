import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TY Time target review \u00b7 Accounting handoffs returned for correction", async () => {
  await checkTimeTarget("package-in-review-to-draft", "in_review", "draft");
});
