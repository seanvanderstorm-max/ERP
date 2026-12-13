import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SN Time target review \u00b7 Time to submit an installed progress review", async () => {
  await checkTimeTarget("progress-draft-to-in-review", "draft", "in_review");
});
