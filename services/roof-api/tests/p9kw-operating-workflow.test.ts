import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KW Daily field reports awaiting supervisor review", async () => {
  await checkBaseline("field-in-review-open", {"from": "in_review", "to": null, "title": "Daily field reports awaiting supervisor review"});
});
