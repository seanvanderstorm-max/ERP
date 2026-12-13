import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UF Target history \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkTargetHistory("estimate-draft-open", "draft", null);
});
