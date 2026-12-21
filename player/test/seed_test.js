#!/usr/bin/env node
/*
 * Runs supabase/migrations/*.sql and supabase/seed.sql in an in-memory Postgres
 * (PGlite) and checks that every simulation in the manifest can store a
 * comparison. Never contacts the real Supabase project.
 *
 * Usage:   node seed_test.js          Requires: npm ci
 */
const { PGlite } = require('@electric-sql/pglite');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf-8');

(async () => {
  const db = new PGlite();
  // Supabase ships these roles; a bare Postgres doesn't
  await db.exec('create role anon; create role authenticated;');
  for (const f of fs.readdirSync(path.join(ROOT, 'supabase', 'migrations')).sort()) {
    await db.exec(read('supabase', 'migrations', f));
    console.log('✔ migration ' + f);
  }
  await db.exec(read('supabase', 'seed.sql'));

  const catalog = JSON.parse(read('player', 'manifest.json')).sims.map((s) => s.id).sort();
  const seeded = (await db.query('select id from known_sims')).rows.map((r) => r.id).sort();
  assert.deepStrictEqual(seeded, catalog, 'supabase/seed.sql is out of date: run python supabase/gen_seed.py');
  console.log('✔ seed.sql matches the manifest (' + seeded.length + ' simulations)');

  await db.exec('set role anon');
  const lengths = [...new Set(catalog.map((id) => id.length))];
  for (const id of lengths.map((n) => catalog.find((i) => i.length === n))) {
    // the function allows 20 calls an hour per caller, so one id of each length
    const r = (await db.query("select submit_run($1, 'en', 'mba', 50, 5) as r", [id])).rows[0].r;
    assert.ok(r.run_id, id + ': ' + JSON.stringify(r));
  }
  console.log('✔ submit_run() accepts ids of ' + lengths.sort().join(', ') + ' digits as anon');
  await assert.rejects(db.query('select * from runs'), /permission denied/);
  console.log('✔ anon still cannot read stored runs');
  await db.close();
})().catch((e) => { console.error('✘ ' + e.message); process.exit(1); });
