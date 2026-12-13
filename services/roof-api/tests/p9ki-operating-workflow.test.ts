import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KI Material receipts awaiting acceptance", async () => {
  await checkBaseline("receipt-in-review-open", {"from": "in_review", "to": null, "title": "Material receipts awaiting acceptance"});
});
