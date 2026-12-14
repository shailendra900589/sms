export const DASHBOARD_SNAPSHOT_DATE = null;
export const DASHBOARD_CARD_SPANS = [3, 2, 2, 2, 3, 4, 4, 4, 4, 4, 4, 3, 3, 3, 3];

export const DASHBOARD_SNAPSHOT = { date: null, cards: [], cashRows: [], bankRows: [], recovery: [], pending: [] };

export function snapshotDashboard(date, branchName = "") {
  if (String(date || "").slice(0, 10) !== DASHBOARD_SNAPSHOT.date) return null;
  const snap = DASHBOARD_SNAPSHOT;
  if (!branchName) return { ...snap, cards: snap.cards.map((row) => [...row]) };
  const cashRows = snap.cashRows.filter((row) => row.branch === branchName);
  const bankRows = snap.bankRows.filter((row) => row.branch === branchName);
  const recovery = snap.recovery.filter((row) => row.branch === branchName);
  const pending = snap.pending.filter((row) => row.branch === branchName);
  return {
    ...snap,
    cards: snap.cards.map((row) => [...row]),
    cashRows,
    cashTotal: cashRows.reduce((total, row) => total + row.amount, 0),
    bankRows,
    bankTotal: bankRows.reduce((total, row) => total + row.amount, 0),
    recovery,
    recoveryTotal: recovery.reduce(
      (total, row) => ({
        demand: total.demand + row.demand,
        recovered: total.recovered + row.recovered,
        due: total.due + row.due,
      }),
      { demand: 0, recovered: 0, due: 0 },
    ),
    pending,
    pendingTotal: pending.reduce((total, row) => total + row.count, 0),
  };
}
