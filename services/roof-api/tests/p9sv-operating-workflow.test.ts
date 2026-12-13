import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SV Time target review \u00b7 Time to assemble a job closeout", async () => {
  await checkTimeTarget("closeout-draft-to-in-review", "draft", "in_review");
});
