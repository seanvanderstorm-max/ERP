import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XV Target history \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkTargetHistory("package-in-review-open", "in_review", null);
});
