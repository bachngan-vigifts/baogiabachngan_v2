import { createTestDb } from './postgres.ts';
import { seedStaff, PASSWORD } from './staff-fixture.ts';
import { createAppRouter } from '../../src/app/router.ts';
const origin = 'https://trial.test';
export async function setupPayroll() {
  const { db, d1, client } = await createTestDb(); await seedStaff(d1);
  const router = createAppRouter();
  const call = async (path: string, cookie = '', method = 'GET', body?: object) => {
    const res = await router.handle(new Request(origin + '/api/staff' + path, { method, headers: { origin, 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined }), { db, passwordIterations: 1000, sapoOrderPush: 'off' as const });
    return { status: res.status, data: await res.json() as any };
  };
  const login = async (email: string) => (await router.handle(new Request(origin + '/api/staff/login', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) }), { db, passwordIterations: 1000, sapoOrderPush: 'off' as const }))
    .headers.get('set-cookie')!.split(';')[0]!;
  return { db, call, client, emp: await login('emp@x.vn'), mgr: await login('mgr@x.vn') };
}
