import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VR Target history \u00b7 Material receipts returned for correction", async () => {
  await checkTargetHistory("receipt-in-review-to-draft", "in_review", "draft");
});
