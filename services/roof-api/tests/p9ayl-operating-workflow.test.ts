import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYL Weekly record movement \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkRecordMovement("package-draft-open", "draft", null);
});
