import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WM Target history \u00b7 Time to submit punch item evidence", async () => {
  await checkTargetHistory("punch-draft-to-in-review", "draft", "in_review");
});
