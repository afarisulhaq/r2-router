import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { testDatabase } from './db';
import { ensureTestAdmin } from './helpers';
import { loadModule, loadRoute, loadPage, requestEvent, isHttpError, responseJson } from './helpers';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const db = testDatabase();
try {
  const security = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const users = await loadRoute(vite, '/src/routes/api/users/+server.ts');
  const teams = await loadRoute(vite, '/src/routes/api/teams/+server.ts');
  const team = await loadRoute(vite, '/src/routes/api/teams/[id]/+server.ts');
  const access = await loadRoute(vite, '/src/routes/api/teams/[id]/access/+server.ts');
  const members = await loadRoute(vite, '/src/routes/api/teams/[id]/members/+server.ts');
  const member = await loadRoute(vite, '/src/routes/api/teams/[id]/members/[userId]/+server.ts');
  const connection = await loadRoute(vite, '/src/routes/api/connections/[id]/+server.ts');
  const objects = await loadRoute(vite, '/src/routes/api/connections/[id]/objects/+server.ts');
  const connections = await loadRoute(vite, '/src/routes/api/connections/+server.ts');
  const page = await loadPage<{ meId: string; team: { id: string; personal: boolean; can_manage: boolean; members: { id: string; account_role: string }[]; access: { user_id: string; connection_id: string; permission: string }[] } | null; connections: { id: string }[] }>(vite, '/src/routes/(app)/team/+page.server.ts');
  const activeTeamApi = await loadRoute(vite, '/src/routes/api/active-team/+server.ts');
  const teamModule = await loadModule<typeof import('../src/lib/server/active-team.ts')>(vite, '/src/lib/server/active-team.ts');
  const secret = 'a-test-secret-that-is-longer-than-32-characters';
  const settings = { DB: db, drizzle: db.drizzle, schema: db.schema, dialect: db.dialect, ENCRYPTION_KEY: secret, SESSION_SECRET: secret };
  const adminToken = await security.sessionToken(secret, await ensureTestAdmin(db));
  let token = adminToken;
  const as = async (userId: string | null) => { token = userId ? await security.sessionToken(secret, userId, 1) : adminToken; };
  const event = (method: string, path: string, input?: unknown, params: Record<string, string> = {}) => requestEvent({
    platform: { env: settings }, params, cookies: { get: () => token, set: () => {}, delete: () => {} },
    url: new URL('https://app.local' + path),
    request: new Request('https://app.local' + path, { method, headers: { 'content-type': 'application/json' }, body: input === undefined ? undefined : JSON.stringify(input) })
  });
  const status = async (promise: Promise<unknown>) => { try { await promise; return 200; } catch (cause) { assert.ok(isHttpError(cause), String(cause)); return cause.status; } };
  type TeamsPayload = { teams: { id: string; name: string; personal: boolean; my_role: string | null; can_manage: boolean; members: { id: string; role: string }[]; access: { user_id: string; connection_id: string; permission: string }[] }[]; connections: { id: string; name: string; team_id: string }[] };
  const listTeams = async () => responseJson<TeamsPayload>(await teams.GET(event('GET', '/api/teams')));
  const visibleBuckets = async (teamId?: string) => Object.fromEntries((await responseJson<{ id: string; permission: string }[]>(await connections.GET(event('GET', '/api/connections' + (teamId ? '?team=' + teamId : ''))))).map(row => [row.id, row.permission]));
  const createUser = async (name: string, email: string) => (await responseJson<{ id: string }>(await users.POST(event('POST', '/api/users', { name, email, password: 'a-long-test-password' })))).id;
  const putAccess = (teamId: string, userId: string, rows: { connectionId: string; permission: string }[]) => access.PUT(event('PUT', '/x', { userId, access: rows }, { id: teamId }));
  const insertBucket = (id: string, teamId: string) => db.prepare('INSERT INTO connections (id,name,account_id,bucket,jurisdiction,access_key_cipher,secret_key_cipher,created_at,team_id) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, id, 'a'.repeat(32), id, '', 'x', 'x', 'now', teamId).run();

  // 1. Akun baru otomatis punya tim pribadi dan menjadi owner-nya.
  const alice = await createUser('Alice', 'alice@example.com');
  const bob = await createUser('Bob', 'bob@example.com');
  const dave = await createUser('Dave', 'dave@example.com');
  const aliceTeam = 'team-' + alice, bobTeam = 'team-' + bob;
  await as(alice);
  let mine = await listTeams();
  assert.equal(mine.teams.length, 1);
  assert.equal(mine.teams[0].id, aliceTeam);
  assert.equal(mine.teams[0].personal, true);
  assert.equal(mine.teams[0].my_role, 'owner');
  assert.equal(mine.teams[0].can_manage, true);
  assert.deepEqual(await visibleBuckets(), {});

  // 2. Bucket dimiliki tim: owner melihat semua bucket timnya dengan izin write. Super admin (role admin) tidak melihat
  //    bucket tim lain dan tidak bisa mengelola tim orang lain.
  await insertBucket('bucket-a', aliceTeam);
  await insertBucket('bucket-b', aliceTeam);
  await insertBucket('bucket-c', bobTeam);
  assert.deepEqual(await visibleBuckets(), { 'bucket-a': 'write', 'bucket-b': 'write' });
  await as(null);
  assert.deepEqual(await visibleBuckets(), {});
  assert.deepEqual(await visibleBuckets(aliceTeam), {});
  assert.equal(await status(objects.GET(event('GET', '/x', undefined, { id: 'bucket-a' }))), 404);
  assert.equal(await status(connection.DELETE(event('DELETE', '/x', undefined, { id: 'bucket-a' }))), 404);
  assert.equal(await status(putAccess(aliceTeam, bob, [])), 404);
  assert.equal(await status(members.POST(event('POST', '/x', { email: 'dave@example.com' }, { id: aliceTeam }))), 404);
  assert.equal(await status(team.PATCH(event('PATCH', '/x', { name: 'Hijack' }, { id: aliceTeam }))), 404);
  assert.deepEqual((await listTeams()).teams.map(item => item.id), ['team-admin']);
  assert.equal(await status(access.PUT(event('PUT', '/x', { userId: 'admin', access: [] }, { id: 'missing' }))), 404);

  // 3. Owner mengundang: pengguna lama langsung masuk, email baru dibuatkan akun tanpa kata sandi + tim pribadi.
  await as(alice);
  const invitedBob = await responseJson<{ id: string; created: boolean }>(await members.POST(event('POST', '/api/teams/x/members', { email: 'BOB@example.com' }, { id: aliceTeam })));
  assert.deepEqual(invitedBob, { id: bob, created: false });
  const invitedCarol = await responseJson<{ id: string; created: boolean }>(await members.POST(event('POST', '/api/teams/x/members', { email: 'carol@example.com', name: 'Carol' }, { id: aliceTeam })));
  assert.equal(invitedCarol.created, true);
  const carol = invitedCarol.id;
  const carolRow = await db.prepare('SELECT password_hash, role FROM users WHERE id = ?').bind(carol).first<{ password_hash: string; role: string }>();
  assert.equal(carolRow?.password_hash, '');
  assert.equal(carolRow?.role, 'member');
  assert.equal(await db.prepare('SELECT COUNT(*) AS total FROM teams WHERE id = ? AND personal = ?').bind('team-' + carol, 1).first<{ total: number }>().then(row => Number(row?.total)), 1);
  assert.equal(await status(members.POST(event('POST', '/api/teams/x/members', { email: 'bob@example.com' }, { id: aliceTeam }))), 409);
  assert.equal(await status(members.POST(event('POST', '/api/teams/x/members', { email: 'not-an-email' }, { id: aliceTeam }))), 400);
  assert.equal(await status(members.POST(event('POST', '/api/teams/x/members', { email: 'x@example.com', role: 'boss' }, { id: aliceTeam }))), 400);

  // 4. Member baru belum melihat bucket apa pun; owner memberi izin per member, hanya untuk bucket timnya sendiri.
  await as(bob);
  assert.deepEqual(await visibleBuckets(aliceTeam), {});
  assert.equal(await status(objects.GET(event('GET', '/x', undefined, { id: 'bucket-a' }))), 404);
  await as(alice);
  await putAccess(aliceTeam, bob, [{ connectionId: 'bucket-a', permission: 'read' }]);
  await putAccess(aliceTeam, carol, [{ connectionId: 'bucket-a', permission: 'read' }, { connectionId: 'bucket-b', permission: 'write' }]);
  assert.equal(await status(putAccess(aliceTeam, bob, [{ connectionId: 'nope', permission: 'read' }])), 400);
  assert.equal(await status(putAccess(aliceTeam, bob, [{ connectionId: 'bucket-c', permission: 'read' }])), 400);
  assert.equal(await status(putAccess(aliceTeam, bob, [{ connectionId: 'bucket-a', permission: 'admin' }])), 400);
  assert.equal(await status(putAccess(aliceTeam, bob, [{ connectionId: 'bucket-a', permission: 'read' }, { connectionId: 'bucket-a', permission: 'write' }])), 400);
  assert.equal(await status(putAccess(aliceTeam, alice, [])), 400);
  assert.equal(await status(putAccess(aliceTeam, dave, [])), 404);
  await as(bob);
  assert.deepEqual(await visibleBuckets(aliceTeam), { 'bucket-a': 'read' });
  assert.equal(await status(putAccess(aliceTeam, bob, [{ connectionId: 'bucket-a', permission: 'write' }])), 403);
  assert.equal(await status(members.POST(event('POST', '/api/teams/x/members', { email: 'dave@example.com' }, { id: aliceTeam }))), 403);
  assert.equal(await status(member.DELETE(event('DELETE', '/x', undefined, { id: aliceTeam, userId: carol }))), 403);
  assert.equal(await status(team.PATCH(event('PATCH', '/x', { name: 'Hijack' }, { id: aliceTeam }))), 403);
  assert.equal(await status(connection.DELETE(event('DELETE', '/x', undefined, { id: 'bucket-a' }))), 403);
  mine = await listTeams();
  assert.equal(mine.teams.length, 2);
  const shared = mine.teams.find(item => item.id === aliceTeam)!;
  assert.equal(shared.my_role, 'member');
  assert.equal(shared.can_manage, false);
  assert.deepEqual(shared.access.map(item => item.user_id), [bob]);
  assert.deepEqual(mine.connections.filter(item => item.team_id === aliceTeam).map(item => item.id), ['bucket-a']);
  await as(dave);
  assert.equal(await status(members.POST(event('POST', '/api/teams/x/members', { email: 'dave@example.com' }, { id: aliceTeam }))), 404);
  assert.equal((await listTeams()).teams.length, 1);

  // 5. Izin tidak digabung antar team: bucket milik satu team, jadi izin Bob mengikuti team pemilik bucket itu.
  await as(bob);
  assert.deepEqual(await visibleBuckets(bobTeam), { 'bucket-c': 'write' });
  assert.deepEqual(await visibleBuckets(aliceTeam), { 'bucket-a': 'read' });
  assert.deepEqual(await visibleBuckets(), { 'bucket-c': 'write' });
  await as(carol);
  assert.deepEqual(await visibleBuckets(aliceTeam), { 'bucket-a': 'read', 'bucket-b': 'write' });
  assert.deepEqual(await visibleBuckets(bobTeam), {});

  // 6. Owner: promosi, demosi, guard owner terakhir. Owner punya akses penuh; baris izin lama tidak hidup kembali.
  await as(alice);
  await member.PATCH(event('PATCH', '/x', { role: 'owner' }, { id: aliceTeam, userId: bob }));
  assert.equal(await db.prepare('SELECT COUNT(*) AS total FROM team_member_access WHERE user_id = ? AND team_id = ?').bind(bob, aliceTeam).first<{ total: number }>().then(row => Number(row?.total)), 0);
  assert.equal(await status(member.PATCH(event('PATCH', '/x', { role: 'wizard' }, { id: aliceTeam, userId: bob }))), 400);
  await as(bob);
  assert.deepEqual(await visibleBuckets(aliceTeam), { 'bucket-a': 'write', 'bucket-b': 'write' });
  assert.equal(await status(members.POST(event('POST', '/x', { email: 'dave@example.com' }, { id: aliceTeam }))), 200);
  await as(alice);
  await member.PATCH(event('PATCH', '/x', { role: 'member' }, { id: aliceTeam, userId: bob }));
  await as(bob);
  assert.deepEqual(await visibleBuckets(aliceTeam), {});
  await as(alice);
  assert.equal(await status(member.PATCH(event('PATCH', '/x', { role: 'member' }, { id: aliceTeam, userId: alice }))), 400);
  assert.equal(await status(member.DELETE(event('DELETE', '/x', undefined, { id: aliceTeam, userId: alice }))), 400);
  assert.equal(await status(member.DELETE(event('DELETE', '/x', undefined, { id: aliceTeam, userId: 'ghost' }))), 404);
  assert.equal(await status(team.DELETE(event('DELETE', '/x', undefined, { id: aliceTeam }))), 400);
  await team.PATCH(event('PATCH', '/x', { name: 'Alice & friends' }, { id: aliceTeam }));
  assert.equal((await listTeams()).teams.find(item => item.id === aliceTeam)?.name, 'Alice & friends');

  // 7. Mengeluarkan anggota langsung mencabut akses (dan baris izinnya); anggota boleh keluar sendiri kecuali dari tim pribadinya.
  await member.DELETE(event('DELETE', '/x', undefined, { id: aliceTeam, userId: carol }));
  assert.equal(await db.prepare('SELECT COUNT(*) AS total FROM team_member_access WHERE user_id = ?').bind(carol).first<{ total: number }>().then(row => Number(row?.total)), 0);
  await as(carol);
  assert.deepEqual(await visibleBuckets(aliceTeam), {});
  assert.equal(await status(objects.GET(event('GET', '/x', undefined, { id: 'bucket-b' }))), 404);
  await as(alice);
  await putAccess(aliceTeam, bob, [{ connectionId: 'bucket-a', permission: 'read' }]);
  await as(bob);
  assert.deepEqual(await visibleBuckets(aliceTeam), { 'bucket-a': 'read' });
  await member.DELETE(event('DELETE', '/x', undefined, { id: aliceTeam, userId: bob }));
  assert.deepEqual(await visibleBuckets(aliceTeam), {});
  assert.equal(await status(member.DELETE(event('DELETE', '/x', undefined, { id: bobTeam, userId: bob }))), 400);

  // 8. Team bersama dibuat pengguna mana pun (pembuatnya menjadi owner), dihapus owner-nya; team yang masih punya bucket tidak bisa dihapus.
  await as(null);
  const ops = (await responseJson<{ id: string }>(await teams.POST(event('POST', '/api/teams', { name: 'Ops' })))).id;
  assert.equal(await status(teams.POST(event('POST', '/api/teams', { name: '' }))), 400);
  // Pengguna biasa (bukan admin) juga boleh membuat team sendiri dan otomatis menjadi owner-nya; tanpa sesi ditolak.
  await as(bob);
  const bobsOwn = (await responseJson<{ id: string }>(await teams.POST(event('POST', '/api/teams', { name: 'Bob Team' })))).id;
  const bobTeams = (await listTeams()).teams;
  const bobsView = bobTeams.find(item => item.id === bobsOwn);
  assert.equal(bobsView?.my_role, 'owner');
  assert.equal(bobsView?.can_manage, true);
  assert.equal(await status(team.DELETE(event('DELETE', '/x', undefined, { id: bobsOwn }))), 200);
  await as(null);
  await insertBucket('bucket-ops', ops);
  await members.POST(event('POST', '/x', { email: 'bob@example.com' }, { id: ops }));
  await putAccess(ops, bob, [{ connectionId: 'bucket-ops', permission: 'write' }]);
  assert.equal(await status(team.DELETE(event('DELETE', '/x', undefined, { id: ops }))), 409);
  await as(bob);
  assert.equal(await status(team.DELETE(event('DELETE', '/x', undefined, { id: ops }))), 403);
  assert.deepEqual(await visibleBuckets(ops), { 'bucket-ops': 'write' });
  await as(null);
  await connection.DELETE(event('DELETE', '/x', undefined, { id: 'bucket-ops' }));
  await team.DELETE(event('DELETE', '/x', undefined, { id: ops }));
  assert.equal((await listTeams()).teams.some(item => item.id === ops), false);
  assert.equal(await db.prepare('SELECT COUNT(*) AS total FROM users WHERE id = ?').bind(bob).first<{ total: number }>().then(row => Number(row?.total)), 1);

  // 9. Halaman Member menampilkan satu team aktif: hanya team tempat pengguna menjadi anggota, juga untuk super admin.
  const withTeam = (activeTeamId: string | null) => Object.assign(event('GET', '/team'), { parent: async () => ({ activeTeamId }) });
  await as(alice);
  const loaded = await page.load(withTeam(aliceTeam));
  assert.equal(loaded.team?.id, aliceTeam);
  assert.equal(loaded.team?.personal, true);
  assert.equal(loaded.team?.can_manage, true);
  assert.deepEqual(loaded.connections.map(item => item.id), ['bucket-a', 'bucket-b']);
  assert.ok(loaded.team?.access.every(item => item.permission === 'read' || item.permission === 'write'));
  await as(dave);
  const own = await page.load(withTeam('team-' + dave));
  assert.equal(own.team?.id, 'team-' + dave);
  const joined = await page.load(withTeam(aliceTeam));
  assert.equal(joined.team?.can_manage, false);
  assert.deepEqual(joined.connections, []);
  assert.equal((await page.load(withTeam(bobTeam))).team, null);
  assert.equal((await page.load(withTeam(null))).team, null);
  await as(null);
  assert.equal((await page.load(withTeam(aliceTeam))).team, null);
  assert.equal((await page.load(withTeam('team-admin'))).team?.id, 'team-admin');

  // 10. Dropdown team: pilihan = tim sendiri (tim pribadi dulu); super admin pun tidak melihat tim orang lain.
  await as(dave);
  const daveOptions = await teamModule.loadTeamOptions(settings as never, { id: dave, name: 'Dave', email: 'dave@example.com', role: 'member', admin: false, mustChangePassword: false });
  assert.deepEqual(daveOptions.map(item => item.id), ['team-' + dave, aliceTeam]);
  assert.equal(daveOptions[0].name, "Dave's team");
  assert.ok(daveOptions.every(item => item.mine));
  assert.equal((await responseJson<{ id: string }>(await activeTeamApi.PUT(event('PUT', '/api/active-team', { id: aliceTeam })))).id, aliceTeam);
  assert.equal(await status(activeTeamApi.PUT(event('PUT', '/api/active-team', { id: 'team-' + bob }))), 404);
  assert.equal(await status(activeTeamApi.PUT(event('PUT', '/api/active-team', {}))), 404);
  await as(null);
  const adminOptions = await teamModule.loadTeamOptions(settings as never, { id: 'admin', name: 'Admin', email: 'a@example.com', role: 'admin', admin: true, mustChangePassword: false });
  assert.deepEqual(adminOptions.map(item => item.id), ['team-admin']);
  assert.equal(await status(activeTeamApi.PUT(event('PUT', '/api/active-team', { id: 'team-' + bob }))), 404);
  console.log('Passed: personal team per user, invitations, team-owned buckets, per-member permissions, super admin without bucket access, team deletion, and team selection.');
} finally { db.close(); await vite.close(); }
