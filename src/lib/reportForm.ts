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
 * (matched by id, so a new array with the same areas changes nothing). When nothing valid is
 * selected, the only available area is used if there is exactly one; with several areas the
 * person must choose, so a report is never attached to an area they did not pick.
 */
export function resolveReportAreaId(selectedAreaId: string, areas: ReadonlyArray<{ id: string }>) {
  if (selectedAreaId && areas.some((area) => area.id === selectedAreaId)) return selectedAreaId;
  return areas.length === 1 ? areas[0].id : "";
}
