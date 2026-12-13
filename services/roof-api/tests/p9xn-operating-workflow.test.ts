import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XN Target history \u00b7 Time to submit an invoice match", async () => {
  await checkTargetHistory("match-draft-to-in-review", "draft", "in_review");
});
