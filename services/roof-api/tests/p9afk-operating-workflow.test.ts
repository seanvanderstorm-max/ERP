import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFK Weekly observations \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkWeekStays("package-draft-open", "draft", null);
});
