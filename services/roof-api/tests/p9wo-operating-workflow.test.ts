import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WO Target history \u00b7 Punch evidence returned for correction", async () => {
  await checkTargetHistory("punch-in-review-to-draft", "in_review", "draft");
});
