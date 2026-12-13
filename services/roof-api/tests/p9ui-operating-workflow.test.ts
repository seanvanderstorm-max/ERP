import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UI Target history \u00b7 Proposals returned for rewriting", async () => {
  await checkTargetHistory("proposal-in-review-to-draft", "in_review", "draft");
});
