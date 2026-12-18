import assert from "node:assert/strict";
import test from "node:test";
import { nextTrapFocusIndex } from "./focusTrap.ts";

test("Tab on the last control wraps to the first", () => {
  assert.equal(nextTrapFocusIndex(4, 3, false), 0);
});

test("Shift+Tab on the first control wraps to the last", () => {
  assert.equal(nextTrapFocusIndex(4, 0, true), 3);
});

test("movement inside the dialog is left to the browser", () => {
  assert.equal(nextTrapFocusIndex(4, 1, false), null);
  assert.equal(nextTrapFocusIndex(4, 2, true), null);
});

test("focus outside the dialog is pulled back in", () => {
  assert.equal(nextTrapFocusIndex(4, -1, false), 0);
  assert.equal(nextTrapFocusIndex(4, -1, true), 3);
});

test("a dialog with no focusable controls blocks Tab", () => {
  assert.equal(nextTrapFocusIndex(0, -1, false), -1);
});

test("a single control keeps focus on itself", () => {
  assert.equal(nextTrapFocusIndex(1, 0, false), 0);
  assert.equal(nextTrapFocusIndex(1, 0, true), 0);
});
