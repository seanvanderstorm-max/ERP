import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WC Target history \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkTargetHistory("plan-in-review-open", "in_review", null);
});
