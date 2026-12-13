import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WS Target history \u00b7 Closeout packets returned for missing support", async () => {
  await checkTargetHistory("closeout-in-review-to-draft", "in_review", "draft");
});
