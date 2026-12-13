import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XQ Target history \u00b7 Invoice matches awaiting review", async () => {
  await checkTargetHistory("match-in-review-open", "in_review", null);
});
