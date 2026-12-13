import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TN Time target review \u00b7 Time to submit a variance explanation", async () => {
  await checkTimeTarget("variance-draft-to-in-review", "draft", "in_review");
});
