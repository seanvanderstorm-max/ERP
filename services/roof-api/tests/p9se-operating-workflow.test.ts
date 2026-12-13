import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SE Time target review \u00b7 Time to submit a crew plan", async () => {
  await checkTimeTarget("plan-draft-to-in-review", "draft", "in_review");
});
