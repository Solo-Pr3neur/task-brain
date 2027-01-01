export const deps = {
  save() {},
  render() {},
  switchPhase() {},
  renderDashboard() {},
  renderYear() {},
  renderDayCalendar() {},
  renderProjectBoard() {},
  renderOrganize() {},
  renderSchedule() {},
  ensureYearWeekMonday() {},
  ghConnected() { return false; },
  ghPush() {},
  weekLnoStats() { return null; },
  renderDevelop() {},
  /** The plan on this device changed: encrypted sync sends it (js/box-sync.js). */
  planChanged() {},
  /** A line about encrypted sync for the footer, or '' when it is off. */
  boxStatus() { return ''; },
  /** Something about encrypted sync the user has to see, also when the footer shows GitHub sync. */
  boxNotice() { return ''; },
  /** The data panel was closed. */
  dataClosed() {},
  /** After data.json saved: Dojo orders export (js/dojo.js). */
  afterPush() {},
  /** Spaced review handed to Dojo for this learn task? (js/dojo.js) */
  dojoOwnsReviews() { return false; },
  refreshDojoProgress() { return Promise.resolve(null); },
};
