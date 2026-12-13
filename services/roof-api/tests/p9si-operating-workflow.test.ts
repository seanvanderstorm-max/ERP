import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SI Time target review \u00b7 Time to submit daily field records", async () => {
  await checkTimeTarget("field-draft-to-in-review", "draft", "in_review");
});
