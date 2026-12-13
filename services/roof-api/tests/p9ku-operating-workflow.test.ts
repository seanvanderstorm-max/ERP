import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KU Daily reports returned to the field", async () => {
  await checkBaseline("field-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Daily reports returned to the field"});
});
