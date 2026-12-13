import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RX Time target review \u00b7 Unsubmitted material receipts", async () => {
  await checkTimeTarget("receipt-draft-open", "draft", null);
});
