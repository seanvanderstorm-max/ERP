import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUH Record week comparison \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkRecordWeeks("variance-in-review-open", "in_review", null);
});
