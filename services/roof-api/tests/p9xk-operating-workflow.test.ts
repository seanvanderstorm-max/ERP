import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XK Target history \u00b7 Variance explanations returned to the preparer", async () => {
  await checkTargetHistory("variance-in-review-to-draft", "in_review", "draft");
});
