import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WD Target history \u00b7 Time to submit daily field records", async () => {
  await checkTargetHistory("field-draft-to-in-review", "draft", "in_review");
});
