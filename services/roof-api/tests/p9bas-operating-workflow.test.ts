import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9BAS Weekly total reconciliation \u00b7 Daily field reports awaiting submission", async () => {
  await checkMovementTotals("field-draft-open", "draft", null);
});
