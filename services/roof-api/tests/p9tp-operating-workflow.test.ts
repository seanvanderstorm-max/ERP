import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TP Time target review \u00b7 Variance explanations returned to the preparer", async () => {
  await checkTimeTarget("variance-in-review-to-draft", "in_review", "draft");
});
