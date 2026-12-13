import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VP Target history \u00b7 Time to submit a material receipt", async () => {
  await checkTargetHistory("receipt-draft-to-in-review", "draft", "in_review");
});
