import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TC Time target review \u00b7 Job-cost sources returned for correction", async () => {
  await checkTimeTarget("source-in-review-to-draft", "in_review", "draft");
});
