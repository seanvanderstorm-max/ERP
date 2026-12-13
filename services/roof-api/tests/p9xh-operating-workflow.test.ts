import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XH Target history \u00b7 Cost changes awaiting review", async () => {
  await checkTargetHistory("change-in-review-open", "in_review", null);
});
