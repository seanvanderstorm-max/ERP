import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VN Target history \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkTargetHistory("issue-uncertain-open", "uncertain", null);
});
