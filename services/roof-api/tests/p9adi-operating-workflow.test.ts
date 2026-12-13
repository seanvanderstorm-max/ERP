import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADI Weekly observations \u00b7 Unsubmitted material receipts", async () => {
  await checkWeekStays("receipt-draft-open", "draft", null);
});
