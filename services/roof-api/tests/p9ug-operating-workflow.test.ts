import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UG Target history \u00b7 Time to prepare a proposal for review", async () => {
  await checkTargetHistory("proposal-draft-to-in-review", "draft", "in_review");
});
