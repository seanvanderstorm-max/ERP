import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JV Time to submit a purchase order", async () => {
  await checkBaseline("order-draft-to-in-review", {"from": "draft", "to": "in_review", "title": "Time to submit a purchase order"});
});
