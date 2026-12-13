import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SJ Time target review \u00b7 Time to accept crew production records", async () => {
  await checkTimeTarget("field-in-review-to-accepted", "in_review", "accepted");
});
