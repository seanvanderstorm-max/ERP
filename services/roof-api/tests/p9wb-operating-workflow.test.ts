import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WB Target history \u00b7 Crew plans returned for revision", async () => {
  await checkTargetHistory("plan-in-review-to-draft", "in_review", "draft");
});
