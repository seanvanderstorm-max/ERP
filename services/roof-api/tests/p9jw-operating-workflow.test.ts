import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JW Time to clear a purchase order for issuance", async () => {
  await checkBaseline("order-in-review-to-prepared", {"from": "in_review", "to": "prepared", "title": "Time to clear a purchase order for issuance"});
});
