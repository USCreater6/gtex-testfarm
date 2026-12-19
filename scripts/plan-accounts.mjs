// How many fresh demo accounts a load run needs: the same numbers k6/load.js uses
// (each runner takes the peak users of its share, rounded up to an even number so contact pairs stay together).
// Usage: node scripts/plan-accounts.mjs <smoke|steps> <shards> <max_users (0 = no cap)>
import { readFileSync } from 'node:fs';

const [profile = 'smoke', shardsIn = '1', capIn = '0'] = process.argv.slice(2);
const limits = JSON.parse(readFileSync(new URL('../config/limits.json', import.meta.url)));
const shards = Math.max(1, Number(shardsIn) || 1);
const cap = Number(capIn) || 0;
const steps = (limits.profiles[profile] ?? []).filter((s) => !cap || s.target <= cap);
const per = Math.max(2, ...steps.map((s) => Math.max(2, Math.ceil(s.target / shards / 2) * 2)));
console.log(per * shards);
