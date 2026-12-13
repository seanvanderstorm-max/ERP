import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VI Target history \u00b7 Purchase orders returned for correction", async () => {
  await checkTargetHistory("order-in-review-to-draft", "in_review", "draft");
});
