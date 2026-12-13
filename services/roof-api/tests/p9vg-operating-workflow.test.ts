import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VG Target history \u00b7 Time to submit a purchase order", async () => {
  await checkTargetHistory("order-draft-to-in-review", "draft", "in_review");
});
