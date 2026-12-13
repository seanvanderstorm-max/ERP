import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WQ Target history \u00b7 Time to assemble a job closeout", async () => {
  await checkTargetHistory("closeout-draft-to-in-review", "draft", "in_review");
});
