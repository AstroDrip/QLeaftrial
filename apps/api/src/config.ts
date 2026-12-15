// Local server settings. The database environment is checked where the client is created
// (lib/pg-pool.ts). Runtime queries use direct PostgreSQL only.
export const config = {
  port: Number(process.env.PORT ?? 3000),
};
