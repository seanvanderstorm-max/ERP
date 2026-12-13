import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MK Accounting handoffs awaiting acceptance", async () => {
  await checkBaseline("package-in-review-open", {"from": "in_review", "to": null, "title": "Accounting handoffs awaiting acceptance"});
});
