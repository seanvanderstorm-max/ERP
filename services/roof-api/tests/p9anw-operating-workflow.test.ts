import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANW Weekly record search \u00b7 Sent proposals awaiting a first response", async () => {
  await checkWeeklyRecordSearch("delivery-sent-open", "sent", null);
});
