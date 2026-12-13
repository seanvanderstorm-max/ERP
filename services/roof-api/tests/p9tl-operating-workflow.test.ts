import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TL Time target review \u00b7 Cost changes returned for clarification", async () => {
  await checkTimeTarget("change-in-review-to-draft", "in_review", "draft");
});
