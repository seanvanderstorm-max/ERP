import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MD Time to approve a supplier invoice match", async () => {
  await checkBaseline("match-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to approve a supplier invoice match"});
});
