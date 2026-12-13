import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XE Target history \u00b7 Time to submit a cost change", async () => {
  await checkTargetHistory("change-draft-to-in-review", "draft", "in_review");
});
