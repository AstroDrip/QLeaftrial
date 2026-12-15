import { startDisposablePostgres } from '../../scripts/disposable-postgres.js';
declare module 'vitest' { export interface ProvidedContext { pgTestDataDir:string; pgTestUrl:string } }
export const PG_TEST_PORT=54329;
export const PG_TEST_DATABASE='qleaves_test';
// Test workers import this after their setup has installed the injected URL.
export const PG_TEST_URL=process.env.DATABASE_URL ?? '';
export default async function setup(project:{provide(key:'pgTestDataDir'|'pgTestUrl',value:string):void}) {
  const cluster=await startDisposablePostgres(PG_TEST_DATABASE,PG_TEST_PORT);
  project.provide('pgTestDataDir',cluster.identity.dataDirectory);
  project.provide('pgTestUrl',cluster.url);
  return ()=>cluster.close();
}
