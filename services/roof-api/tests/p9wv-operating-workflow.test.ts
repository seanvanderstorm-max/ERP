import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WV Target history \u00b7 Time to submit a job-cost source", async () => {
  await checkTargetHistory("source-draft-to-in-review", "draft", "in_review");
});
