import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VJ Target history \u00b7 Purchase orders waiting for review", async () => {
  await checkTargetHistory("order-in-review-open", "in_review", null);
});
