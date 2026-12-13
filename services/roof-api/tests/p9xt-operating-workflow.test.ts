import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XT Target history \u00b7 Accounting handoffs returned for correction", async () => {
  await checkTargetHistory("package-in-review-to-draft", "in_review", "draft");
});
