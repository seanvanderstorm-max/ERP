import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WF Target history \u00b7 Daily reports returned to the field", async () => {
  await checkTargetHistory("field-in-review-to-draft", "in_review", "draft");
});
