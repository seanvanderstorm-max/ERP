import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQO Weekly record search \u00b7 Time to submit an invoice match", async () => {
  await checkWeeklyRecordSearch("match-draft-to-in-review", "draft", "in_review");
});
