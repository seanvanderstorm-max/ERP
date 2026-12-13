import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADE Weekly observations \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkWeekStays("issue-sent-open", "sent", null);
});
