import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build, createServer } from 'vite';

test('publishing the rental website', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rental-test-'));
  process.env.BUSINESS_DATA_DIR = dir;
  let server;
  async function start() {
    server = await createServer({server: {host:'127.0.0.1', port:0, hmr:false, watch:null}, logLevel:'error'});
    await server.listen();
    return server.resolvedUrls.local[0] + 'api/business';
  }
  t.after(async () => {
    await server?.close();
    await unlink(join(dir, 'store.json')).catch(() => {});
    await rmdir(dir);
  });
  let url = await start();
  const read = async (staff = false) => (await fetch(url + (staff ? '/manage' : ''))).json();
  const save = (data, origin) => fetch(url + '/manage', {
    method:'PUT', headers:{'Content-Type':'application/json', ...(origin && {origin})}, body: JSON.stringify(data),
  });
  const initial = await read(true);
  const draft = structuredClone(initial);
  draft.profile.name = 'Example Rentals';
  draft.categories[0].active = false;
  draft.locations[0].active = false;
  draft.items[4].dailyRate = 199;
  draft.inventory.find(r => r.itemId === draft.items[4].id && r.locationId === draft.locations[1].id).onHandQty = 64;
  assert.equal((await save(draft, 'https://unrelated.example')).status, 403);
  assert.equal((await save({...draft, inventory:[]})).status, 422);
  assert.equal((await save({...draft, locations:[]})).status, 422);
  assert.equal((await save({...draft, profile:{...draft.profile, gallery:[]}})).status, 422);
  assert.equal((await save(draft)).status, 200);
  assert.equal((await save(initial)).status, 409);
  await server.close();
  url = await start();
  const visitor = await read();
  assert.equal(visitor.profile.name, draft.profile.name);
  const live = await (await fetch(new URL('/business.json', url))).json();
  assert.equal(live.canManage, true);
  const output = await build({ build: { write: false }, logLevel: 'error' });
  const asset = output.output.find(entry => entry.fileName === 'business.json');
  const snapshot = JSON.parse(asset.source);
  assert.ok(!snapshot.canManage);
  delete live.canManage;
  assert.deepEqual(snapshot, live);
  assert.ok(!visitor.items.some(i => i.categoryId === draft.categories[0].id));
  assert.ok(!visitor.locations.some(l => l.id === draft.locations[0].id));
  assert.ok(!visitor.inventory.some(r => r.locationId === draft.locations[0].id));
  assert.equal(visitor.items.find(i => i.id === draft.items[4].id).dailyRate, 199);
  assert.equal(visitor.inventory.find(r => r.itemId === draft.items[4].id && r.locationId === draft.locations[1].id).onHandQty, 64);
  assert.ok(!visitor.history);
  const staff = await read(true);
  assert.equal(staff.history[0].action, 'WEBSITE_PUBLISHED');
  assert.equal(staff.items.length, initial.items.length);
  assert.equal(staff.locations.length, initial.locations.length);
});
