import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9ME Invoice matches returned for reconciliation", async () => {
  await checkBaseline("match-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Invoice matches returned for reconciliation"});
});
