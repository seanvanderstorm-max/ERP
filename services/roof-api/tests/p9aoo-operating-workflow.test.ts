import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AOO Weekly record search \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkWeeklyRecordSearch("issue-uncertain-open", "uncertain", null);
});
