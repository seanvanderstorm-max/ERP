import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KG Material receipts returned for correction", async () => {
  await checkBaseline("receipt-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Material receipts returned for correction"});
});
