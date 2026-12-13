import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JY Purchase orders waiting for review", async () => {
  await checkBaseline("order-in-review-open", {"from": "in_review", "to": null, "title": "Purchase orders waiting for review"});
});
