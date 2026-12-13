import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TQ Time target review \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkTimeTarget("variance-in-review-open", "in_review", null);
});
