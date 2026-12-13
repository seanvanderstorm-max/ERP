import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SM Time target review \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkTimeTarget("field-in-review-open", "in_review", null);
});
