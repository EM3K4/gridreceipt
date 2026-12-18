import assert from "node:assert/strict";
import test from "node:test";
import { resolveReportAreaId, shouldResetReportForm } from "./reportForm.ts";

// These tests cover the reset policy and area selection that RealReportDialog uses. There is no DOM
// test environment in this project, so the component itself is not rendered here.

test("the form resets only when the dialog goes from closed to open", () => {
  assert.equal(shouldResetReportForm(false, true), true);
  assert.equal(shouldResetReportForm(true, true), false);
  assert.equal(shouldResetReportForm(true, false), false);
  assert.equal(shouldResetReportForm(false, false), false);
});

test("a successful report stays on its confirmation while the dashboard refreshes and areas get a new reference", () => {
  // The dialog opens, a report is saved, and onCreated() refreshes the dashboard twice. Each refresh
  // re-renders the dialog with `open` still true and a new `areas` array. Only the open must reset.
  const renders = [
    { open: false, areas: [{ id: "a1" }, { id: "a2" }] },
    { open: true, areas: [{ id: "a1" }, { id: "a2" }] },
    { open: true, areas: [{ id: "a1" }, { id: "a2" }] },
    { open: true, areas: [{ id: "a1" }, { id: "a2" }] },
  ];
  assert.notEqual(renders[1].areas, renders[2].areas);

  let wasOpen = false;
  const resets: boolean[] = [];
  for (const render of renders) {
    resets.push(shouldResetReportForm(wasOpen, render.open));
    wasOpen = render.open;
  }
  assert.deepEqual(resets, [false, true, false, false]);
});

test("closing and reopening the dialog starts a fresh form", () => {
  let wasOpen = false;
  const resets: boolean[] = [];
  for (const open of [true, true, false, true]) {
    resets.push(shouldResetReportForm(wasOpen, open));
    wasOpen = open;
  }
  assert.deepEqual(resets, [true, false, false, true]);
});

test("a refreshed areas array with the same areas keeps the selected area", () => {
  const before = [{ id: "a1" }, { id: "a2" }, { id: "a3" }];
  const after = [{ id: "a1" }, { id: "a2" }, { id: "a3" }];
  assert.notEqual(before, after);
  assert.equal(resolveReportAreaId("a2", before), "a2");
  assert.equal(resolveReportAreaId("a2", after), "a2");
});

test("area selection never silently picks an area for the person", () => {
  const areas = [{ id: "a1" }, { id: "a2" }];
  assert.equal(resolveReportAreaId("", areas), "");
  assert.equal(resolveReportAreaId("removed", areas), "");
  assert.equal(resolveReportAreaId("a2", areas), "a2");
  assert.equal(resolveReportAreaId("a2", []), "");
  assert.equal(resolveReportAreaId("", []), "");
});

test("a single available area is selected automatically", () => {
  assert.equal(resolveReportAreaId("", [{ id: "only" }]), "only");
  assert.equal(resolveReportAreaId("removed", [{ id: "only" }]), "only");
});
