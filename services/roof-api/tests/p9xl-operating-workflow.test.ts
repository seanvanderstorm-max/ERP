import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XL Target history \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkTargetHistory("variance-in-review-open", "in_review", null);
});
