import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARA Record week comparison \u00b7 Estimates waiting for pricing approval", async () => {
  await checkRecordWeeks("estimate-in-review-open", "in_review", null);
});
