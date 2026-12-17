import assert from "node:assert/strict";
import test from "node:test";
import { DISPLAY_NAME_MAX_LENGTH, suggestedDisplayName } from "./displayName.ts";

test("a provider name pre-fills the display name", () => {
  assert.equal(suggestedDisplayName({ full_name: "Amina Bello" }), "Amina Bello");
  assert.equal(suggestedDisplayName({ name: "Chidi Okafor" }), "Chidi Okafor");
  assert.equal(suggestedDisplayName({ full_name: "Amina Bello", name: "Other" }), "Amina Bello");
});

test("whitespace and control characters are cleaned up", () => {
  assert.equal(suggestedDisplayName({ full_name: "  Amina \n  Bello\t" }), "Amina Bello");
  assert.equal(suggestedDisplayName({ full_name: "Amina\u0000 Bello\u200b" }), "Amina Bello");
});

test("long names are cut to the 80 character limit without splitting a character", () => {
  assert.equal(suggestedDisplayName({ full_name: "a".repeat(200) }).length, DISPLAY_NAME_MAX_LENGTH);
  const emoji = suggestedDisplayName({ full_name: "😀".repeat(100) });
  assert.equal(Array.from(emoji).length, DISPLAY_NAME_MAX_LENGTH);
  assert.doesNotMatch(emoji, /\uFFFD/);
});

test("names that are too short, missing or not strings give an empty suggestion", () => {
  assert.equal(suggestedDisplayName({ full_name: "A" }), "");
  assert.equal(suggestedDisplayName({ full_name: "   " }), "");
  assert.equal(suggestedDisplayName({ full_name: 42, name: ["x"] }), "");
  assert.equal(suggestedDisplayName({}), "");
  assert.equal(suggestedDisplayName(null), "");
  assert.equal(suggestedDisplayName(undefined), "");
  assert.equal(suggestedDisplayName("Amina"), "");
});

test("a usable second field is used when the first is not", () => {
  assert.equal(suggestedDisplayName({ full_name: "", name: "Chidi Okafor" }), "Chidi Okafor");
  assert.equal(suggestedDisplayName({ full_name: 7, name: "Chidi Okafor" }), "Chidi Okafor");
});
