import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WK Target history \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkTargetHistory("progress-in-review-to-draft", "in_review", "draft");
});
