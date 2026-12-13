import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATD Record week comparison \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkRecordWeeks("field-in-review-open", "in_review", null);
});
