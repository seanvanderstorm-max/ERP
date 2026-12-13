import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANS Weekly record search \u00b7 Time from authorization to sending", async () => {
  await checkWeeklyRecordSearch("delivery-authorized-to-sent", "authorized", "sent");
});
