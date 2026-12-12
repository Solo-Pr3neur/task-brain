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
  /** After data.json saved: Dojo orders export (js/dojo.js). */
  afterPush() {},
  /** Spaced review handed to Dojo for this learn task? (js/dojo.js) */
  dojoOwnsReviews() { return false; },
  refreshDojoProgress() { return Promise.resolve(null); },
};
