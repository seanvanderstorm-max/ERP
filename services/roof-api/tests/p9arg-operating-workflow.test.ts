import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARG Record week comparison \u00b7 Proposals awaiting a reviewer", async () => {
  await checkRecordWeeks("proposal-in-review-open", "in_review", null);
});
