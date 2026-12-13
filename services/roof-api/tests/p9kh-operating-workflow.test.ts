import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KH Unsubmitted material receipts", async () => {
  await checkBaseline("receipt-draft-open", {"from": "draft", "to": null, "title": "Unsubmitted material receipts"});
});
