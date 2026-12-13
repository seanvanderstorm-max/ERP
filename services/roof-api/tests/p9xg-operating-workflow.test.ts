import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XG Target history \u00b7 Cost changes returned for clarification", async () => {
  await checkTargetHistory("change-in-review-to-draft", "in_review", "draft");
});
