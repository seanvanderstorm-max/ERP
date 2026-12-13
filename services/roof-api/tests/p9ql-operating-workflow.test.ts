import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QL Time target review \u00b7 Time to prepare a proposal for review", async () => {
  await checkTimeTarget("proposal-draft-to-in-review", "draft", "in_review");
});
