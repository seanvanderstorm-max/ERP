import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SK Time target review \u00b7 Daily reports returned to the field", async () => {
  await checkTimeTarget("field-in-review-to-draft", "in_review", "draft");
});
