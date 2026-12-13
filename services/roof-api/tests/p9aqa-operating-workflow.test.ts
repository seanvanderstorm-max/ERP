import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQA Weekly record search \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkWeeklyRecordSearch("source-draft-open", "draft", null);
});
