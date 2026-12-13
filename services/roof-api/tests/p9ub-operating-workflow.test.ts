import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UB Target history \u00b7 Time to submit an estimate", async () => {
  await checkTargetHistory("estimate-draft-to-in-review", "draft", "in_review");
});
