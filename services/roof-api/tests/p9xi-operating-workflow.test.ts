import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XI Target history \u00b7 Time to submit a variance explanation", async () => {
  await checkTargetHistory("variance-draft-to-in-review", "draft", "in_review");
});
