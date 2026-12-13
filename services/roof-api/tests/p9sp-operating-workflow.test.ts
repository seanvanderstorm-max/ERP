import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SP Time target review \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkTimeTarget("progress-in-review-to-draft", "in_review", "draft");
});
