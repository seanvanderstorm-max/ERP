import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VS Target history \u00b7 Unsubmitted material receipts", async () => {
  await checkTargetHistory("receipt-draft-open", "draft", null);
});
