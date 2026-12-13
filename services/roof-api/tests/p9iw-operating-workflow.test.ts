import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IW Time to clear a proposal for delivery", async () => {
  await checkBaseline("proposal-in-review-to-prepared", {"from": "in_review", "to": "prepared", "title": "Time to clear a proposal for delivery"});
});
