import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OC Weekly comparison \u00b7 Unsubmitted material receipts", async () => {
  await checkOperatingWeeks("receipt-draft-open", "draft", null);
});
