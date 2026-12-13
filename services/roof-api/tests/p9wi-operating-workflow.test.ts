import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WI Target history \u00b7 Time to submit an installed progress review", async () => {
  await checkTargetHistory("progress-draft-to-in-review", "draft", "in_review");
});
