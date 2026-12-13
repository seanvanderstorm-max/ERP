import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WX Target history \u00b7 Job-cost sources returned for correction", async () => {
  await checkTargetHistory("source-in-review-to-draft", "in_review", "draft");
});
