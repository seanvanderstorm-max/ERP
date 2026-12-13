import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOP Weekly record search \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkWeeklyRecordSearch("issue-sent-open", "sent", null);
});
