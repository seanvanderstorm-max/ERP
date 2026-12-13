import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SG Time target review \u00b7 Crew plans returned for revision", async () => {
  await checkTimeTarget("plan-in-review-to-draft", "in_review", "draft");
});
