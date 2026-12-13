import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUM Record week comparison \u00b7 Invoice matches awaiting review", async () => {
  await checkRecordWeeks("match-in-review-open", "in_review", null);
});
