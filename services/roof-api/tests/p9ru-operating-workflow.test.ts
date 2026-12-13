import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RU Time target review \u00b7 Time to submit a material receipt", async () => {
  await checkTimeTarget("receipt-draft-to-in-review", "draft", "in_review");
});
