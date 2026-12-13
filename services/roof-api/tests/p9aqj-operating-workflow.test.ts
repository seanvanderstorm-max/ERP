import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQJ Weekly record search \u00b7 Time to submit a variance explanation", async () => {
  await checkWeeklyRecordSearch("variance-draft-to-in-review", "draft", "in_review");
});
