import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOM Weekly record search \u00b7 Time to record successful supplier dispatch", async () => {
  await checkWeeklyRecordSearch("issue-processing-to-sent", "processing", "sent");
});
