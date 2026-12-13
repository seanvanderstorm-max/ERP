import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RN Time target review \u00b7 Purchase orders returned for correction", async () => {
  await checkTimeTarget("order-in-review-to-draft", "in_review", "draft");
});
