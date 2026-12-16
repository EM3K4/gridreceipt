/**
 * The report form resets only when the dialog changes from closed to open. It must not reset when
 * unrelated props change, such as the dashboard refreshing and passing a new `areas` array after a
 * report is saved, because that would wipe the confirmation the person is looking at.
 */
export function shouldResetReportForm(wasOpen: boolean, isOpen: boolean) {
  return isOpen && !wasOpen;
}

/**
 * The area to use for the form. Keeps the person's selection while it is still in the list
 * (matched by id, so a new array with the same areas changes nothing); otherwise falls back to the
 * first area, or to "" when there are none.
 */
export function resolveReportAreaId(selectedAreaId: string, areas: ReadonlyArray<{ id: string }>) {
  if (selectedAreaId && areas.some((area) => area.id === selectedAreaId)) return selectedAreaId;
  return areas[0]?.id ?? "";
}
