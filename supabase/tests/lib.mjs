// Shared helpers for the database tests: run SQL as a given identity inside the test container.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
export const A = 'aaaaaaaa-0000-0000-0000-00000000000a', B = 'bbbbbbbb-0000-0000-0000-00000000000b', C = 'cccccccc-0000-0000-0000-00000000000c';
export const dashedSql = (s) => s.replace(/'/g, "''");

// Runs SQL as a given identity: role 'authenticated' with a user id, 'anon', or 'admin' (postgres, bypasses RLS).
export function run(who, sql) {
  const prefix = who === 'admin' ? '' : who === 'service' ? "set role service_role; " : who === 'anon' ? "set role anon; set request.jwt.claim.sub = ''; " : `set role authenticated; set request.jwt.claim.sub = '${who}'; `;
  try {
    const out = execFileSync('docker', ['exec', '-i', process.env.PG_CONTAINER ?? 'wegang-pgtest', 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-c', prefix + sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    // psql prints command tags (e.g. "SET") for non-select statements; keep only the last statement's rows.
    const lines = out.split('\n').filter((l) => l && !/^(SET|INSERT \d+ \d+|UPDATE \d+|DELETE \d+|RESET)$/.test(l));
    return { ok: true, out: lines.join('\n') };
  } catch (e) {
    return { ok: false, err: String(e.stderr || e.message).replace(/\n/g, ' ').trim() };
  }
}
export const val = (who, sql) => { const r = run(who, sql); assert.ok(r.ok, `query failed: ${r.err}\n${sql}`); return r.out; };
export const count = (who, sql) => Number(val(who, `select count(*) from (${sql}) q`));
export const fails = (who, sql, pattern) => { const r = run(who, sql); assert.ok(!r.ok, `expected failure but succeeded: ${sql}`); if (pattern) assert.match(r.err, pattern, `wrong error for: ${sql}\n${r.err}`); };
export const affected = (who, dml) => Number(val(who, `with x as (${dml} returning 1) select count(*) from x`));

export const state = { passed: 0 };
export const test = (name, fn) => { try { fn(); state.passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };

