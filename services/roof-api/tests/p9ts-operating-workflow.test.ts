import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TS Time target review \u00b7 Time to submit an invoice match", async () => {
  await checkTimeTarget("match-draft-to-in-review", "draft", "in_review");
});
