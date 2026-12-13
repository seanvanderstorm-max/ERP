import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RZ Time target review \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkTimeTarget("case-draft-to-in-review", "draft", "in_review");
});
