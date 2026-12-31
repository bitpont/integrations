/**
 * A read-only data join for a Strapi 5 page. Run with Node.js 22+.
 * Replace the two example records with published entries from a Strapi
 * collection that has label, network and asset fields.
 * MCP setup: https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
 * No secrets, wallet, transactions or writes.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const entries = [
  { label: "Dai", network: "ethereum", asset: "0x6b175474e89094c44da98b954eedeac495271d0f" },
  { label: "Savings Dai", network: "ethereum", asset: "0x83f20f44975d03b1b09e64809b757c47f942beea" }
];

export function reserveCard(entry, snapshot) {
  const unknown = { label: entry.label, status: "Unknown" };
  if (snapshot?.state !== "available" || snapshot.resource !== "sparklend.markets" ||
      !entry.network || entry.network !== snapshot.data?.network ||
      !/^0x[0-9a-f]{40}$/i.test(entry.asset) || !Array.isArray(snapshot.data.rows)) return unknown;
  const matches = snapshot.data.rows.filter(row => row.asset?.toLowerCase() === entry.asset.toLowerCase());
  if (matches.length !== 1) return unknown;
  const { active, frozen, paused, borrowing } = matches[0];
  if (![active, frozen, paused, borrowing].every(flag => typeof flag === "boolean")) return unknown;
  const status = !active ? "Inactive" : paused ? "Paused" : frozen ? "Frozen"
    : borrowing ? "Borrowing flag on" : "Borrowing flag off";
  // A flag is not an eligibility check. Limits, liquidity and account health may still prevent borrowing.
  return { label: entry.label, status, active, frozen, paused, borrowing, block: snapshot.data.block };
}

async function main() {
  const response = await fetch("https://www.bitpont.com/api/v1/read/sparklend.markets", {
    headers: { "User-Agent": "Bitpont-Reserve-Cards/1.0", "Accept": "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Market read failed with HTTP " + response.status);
  const snapshot = await response.json();
  const cards = entries.map(entry => reserveCard(entry, snapshot));
  console.table(cards);
  assert.equal(reserveCard({ ...entries[0], network: "base" }, snapshot).status, "Unknown");
  assert.equal(reserveCard(entries[0], {state: "unavailable"}).status, "Unknown");
  const duplicate = { ...snapshot, data: { ...snapshot.data, rows: [...snapshot.data.rows, ...snapshot.data.rows] } };
  assert.equal(reserveCard(entries[0], duplicate).status, "Unknown");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
