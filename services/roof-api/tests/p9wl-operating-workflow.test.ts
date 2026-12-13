import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WL Target history \u00b7 Installed progress awaiting verification", async () => {
  await checkTargetHistory("progress-in-review-open", "in_review", null);
});
