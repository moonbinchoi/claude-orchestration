export function diffSnapshots(before, after) {
  // shortcut: one failed repository turns the whole comparison off (S2), compare the remaining repositories when a slow working-directory repository makes this common
  if (before.failed?.length || after.failed?.length) return []; // comparison unreliable: rate S2
  const out = new Set(after.deleted.filter((p) => !before.deleted.includes(p)));
  for (const p of new Set([...Object.keys(before.assets), ...Object.keys(after.assets)]))
    if (before.assets[p] !== after.assets[p]) out.add(p);
  return [...out].sort();
}
