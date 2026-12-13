import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VZ Target history \u00b7 Time to submit a crew plan", async () => {
  await checkTargetHistory("plan-draft-to-in-review", "draft", "in_review");
});
