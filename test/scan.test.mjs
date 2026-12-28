import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBill, findDate } from "../public/js/scan.js";
const today = new Date("2027-01-16T12:00:00Z");
test("restaurant bill: grand total wins over subtotal and taxes", () => {
  const b = parseBill(`BRITTO'S BAR & RESTAURANT
Baga Beach, Goa
GSTIN 30AAAFB1234C1Z5
Tel 0832 2277331
Date: 16/01/2027  Time 14:32
Table 7   Covers 4
Kingfish thali    2   900.00
Fresh lime soda   4   320.00
Sub Total             1,220.00
CGST 2.5%                30.50
SGST 2.5%                30.50
Grand Total          1,281.00
Thank you! Visit again`);
  assert.equal(b.amount, 1281);
  assert.equal(b.sure, true);
  assert.equal(b.shop, "Britto's Bar & Restaurant");
  assert.equal(b.category, "food");
  assert.equal(b.currency, "INR");
  assert.equal(b.date, "2027-01-16");
});
test("fuel slip with the amount on the next line", () => {
  const b = parseBill(`INDIAN OIL
Fuel station Candolim
Date 15-01-27
Product: Petrol
Amount
Rs. 1500.00`);
  assert.equal(b.amount, 1500); assert.equal(b.category, "travel");
});
test("no total line: biggest amount with paise, ignoring phone numbers", () => {
  const b = parseBill(`Corner Store
9822012345
Milk 60.00
Bread 45.00
Chips 120.00`);
  assert.equal(b.amount, 120); assert.equal(b.sure, false); assert.equal(b.shop, "Corner Store");
});
test("total qty and discount lines are not the total", () => {
  const b = parseBill(`Mart
Total Qty 5
Discount 50.00
Net Amount 980.00`);
  assert.equal(b.amount, 980);
});
test("dates in different styles", () => {
  assert.equal(findDate("16 Jan 2027", today), "2027-01-16");
  assert.equal(findDate("Jan 16, 2027", today), "2027-01-16");
  assert.equal(findDate("2027-01-16", today), "2027-01-16");
  assert.equal(findDate("31/02/2027", today), null);
});
test("nothing readable", () => {
  const b = parseBill("~~ ## ~~");
  assert.equal(b.amount, null); assert.equal(b.shop, null);
});
