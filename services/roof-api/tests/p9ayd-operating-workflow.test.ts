import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AYD Weekly record movement \u00b7 Variance explanations still in preparation", async () => {
  await checkRecordMovement("variance-draft-open", "draft", null);
});
