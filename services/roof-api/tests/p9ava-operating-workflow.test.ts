import test from 'node:test';
import {checkRecordMovement} from './helpers/check-record-movement.js';

test("P9AVA Weekly record movement \u00b7 Prepared proposals reopened for revision", async () => {
  await checkRecordMovement("proposal-prepared-to-draft", "prepared", "draft");
});
