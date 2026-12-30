export function addDays(first, days) {
  const d = new Date(first);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function dueDate(first, i, plan) {
  if (plan === "weekly" || plan === "fortnight")
    return addDays(first, i * (plan === "weekly" ? 7 : 15));
  const [y, m, d] = first.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + i, 0));
  last.setUTCDate(Math.min(d, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}
