import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APE Weekly record search \u00b7 Time to submit daily field records", async () => {
  await checkWeeklyRecordSearch("field-draft-to-in-review", "draft", "in_review");
});
