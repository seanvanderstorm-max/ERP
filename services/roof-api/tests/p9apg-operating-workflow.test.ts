import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APG Weekly record search \u00b7 Daily reports returned to the field", async () => {
  await checkWeeklyRecordSearch("field-in-review-to-draft", "in_review", "draft");
});
