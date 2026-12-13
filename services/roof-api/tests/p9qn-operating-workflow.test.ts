import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QN Time target review \u00b7 Proposals returned for rewriting", async () => {
  await checkTimeTarget("proposal-in-review-to-draft", "in_review", "draft");
});
