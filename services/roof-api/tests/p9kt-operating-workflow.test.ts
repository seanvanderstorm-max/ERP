import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KT Time to accept crew production records", async () => {
  await checkBaseline("field-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to accept crew production records"});
});
