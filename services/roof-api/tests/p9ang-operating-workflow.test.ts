import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANG Weekly record search \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkWeeklyRecordSearch("estimate-draft-open", "draft", null);
});
