import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XA Target history \u00b7 Time to submit a job-cost allocation", async () => {
  await checkTargetHistory("allocation-draft-to-in-review", "draft", "in_review");
});
