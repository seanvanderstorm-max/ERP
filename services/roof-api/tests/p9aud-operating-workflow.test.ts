import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUD Record week comparison \u00b7 Cost changes awaiting review", async () => {
  await checkRecordWeeks("change-in-review-open", "in_review", null);
});
