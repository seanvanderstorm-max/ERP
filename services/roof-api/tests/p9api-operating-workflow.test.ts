import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9API Weekly record search \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkWeeklyRecordSearch("field-in-review-open", "in_review", null);
});
