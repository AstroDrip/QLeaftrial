import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { releaseConnection } from "../scripts/inspect-release";

const runCommand = promisify(execFile);
const apiDirectory = fileURLToPath(new URL("..", import.meta.url));
const npmCli = process.env.npm_execpath ?? join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
const postgresqlUrl = "postgresql://qleaves:qleaves@localhost:6543/qleaves?pgbouncer=true&connection_limit=1";
const directUrl = "postgresql://qleaves:qleaves@localhost:5432/qleaves";
const deploymentEnvironmentScript = fileURLToPath(
  new URL("../../../scripts/verify-vercel-env.mjs", import.meta.url),
);

function runProductionPrisma(script: string, arguments_: string[] = []) {
  return runCommand(process.execPath, [npmCli, "run", script, ...arguments_], {
    cwd: apiDirectory,
    env: { ...process.env, DATABASE_URL: postgresqlUrl, DIRECT_URL: directUrl },
  });
}

function selectPostgreSqlWithoutUrl() {

  return runCommand(
    process.execPath,
    [
      "--import", "tsx",
      "--input-type=module",
      "--eval",
      "import './src/lib/prisma.ts'",
    ],
    {
      cwd: apiDirectory,
      // Prisma can load the developer's ignored .env when imported.
      env: { ...process.env, QLEAVES_DATABASE_PROVIDER: "postgresql", DATABASE_URL: "" },
    },
  );
}

function selectProductionWithoutProvider() {

  return runCommand(
    process.execPath,
    [
      "--import", "tsx",
      "--input-type=module",
      "--eval",
      "import './src/lib/prisma.ts'",
    ],
    {
      cwd: apiDirectory,
      env: {
        ...process.env,
        NODE_ENV: "production",
        QLEAVES_DATABASE_PROVIDER: "",
        DATABASE_URL: postgresqlUrl,
        DIRECT_URL: directUrl,
      },
    },
  );
}

function verifyDeploymentEnvironment(
  overrides: Record<string, string | undefined>,
) {
  const environment = { ...process.env };
  delete environment.QLEAVES_DATABASE_PROVIDER;
  delete environment.DATABASE_URL;
  delete environment.SUPABASE_URL;
  delete environment.SUPABASE_PRODUCT_IMAGE_BUCKET;
  delete environment.SUPABASE_SECRET_KEY;
  delete environment.SUPABASE_SERVICE_ROLE_KEY;
  delete environment.RATE_LIMIT_SALT;
  delete environment.VITE_DATABASE_URL;
  delete environment.VITE_DIRECT_URL;
  delete environment.VITE_SUPABASE_SECRET_KEY;
  delete environment.VITE_SUPABASE_SERVICE_ROLE_KEY;
  delete environment.VITE_RATE_LIMIT_SALT;
  delete environment.VITE_QLEAVES_ADMIN_SEED_PASSWORD;

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete environment[key];
    else environment[key] = value;
  }

  return runCommand(process.execPath, [deploymentEnvironmentScript], {
    cwd: fileURLToPath(new URL("../../..", import.meta.url)),
    env: environment,
  });
}



describe("production Prisma workflow", () => {
  it("restricts the release inspection to an explicit TLS Supabase session connection", () => {
    const session = "postgresql://postgres.test:fake@aws-0-ap-south-1.pooler.supabase.com:5432/postgres";
    expect(releaseConnection(session)).toBe(session);
    expect(releaseConnection(`${session}?sslmode=verify-full`)).toBe(session);
    for (const invalid of [session.replace("5432", "6543"), `${session}?pgbouncer=true`, `${session}?sslmode=disable`, session.replace("aws-0-ap-south-1.pooler.supabase.com", "127.0.0.1"), session.replace(/\/postgres$/, "/other")]) {
      expect(() => releaseConnection(invalid)).toThrow();
    }
  });
  it("generates and validates the PostgreSQL client without a live database", async () => {
    const generated = await runProductionPrisma("prisma:generate:production");
    const validated = await runProductionPrisma("prisma:validate:production");
    const deployment = await runProductionPrisma("prisma:deploy:production", ["--", "--help"]);

    expect(generated.stdout).toMatch(/postgresql[\\/]schema\.prisma/);
    expect(validated.stdout).toContain("is valid");
    // Production schema changes go through reviewed, versioned migrations, never `db push`.
    expect(deployment.stdout).toContain("migrate deploy");
  }, 60_000);

  it("requires a PostgreSQL URL before selecting the production client", async () => {
    await expect(selectPostgreSqlWithoutUrl()).rejects.toThrow(
      "DATABASE_URL is required for PostgreSQL runtime selection",
    );
  });



  it("requires an explicit PostgreSQL provider in production", async () => {
    await expect(selectProductionWithoutProvider()).rejects.toThrow(
      "QLEAVES_DATABASE_PROVIDER=postgresql is required in production",
    );
  });

  it("accepts a complete Vercel PostgreSQL runtime configuration", async () => {
    const result = await verifyDeploymentEnvironment({
      QLEAVES_DATABASE_PROVIDER: "postgresql",
      DATABASE_URL: postgresqlUrl,
      SUPABASE_URL: "https://qleaves.supabase.co",
      SUPABASE_PRODUCT_IMAGE_BUCKET: "product-images",
      SUPABASE_SECRET_KEY: "sb_secret_test",
      RATE_LIMIT_SALT: "production-test-rate-limit-salt-32-characters",
    });

    expect(result.stdout).toContain("Vercel runtime environment check passed");
  });

  it.each([undefined, "short", "replace-with-a-strong-rate-limit-salt"])(
    "rejects production without a strong non-placeholder rate-limit salt (%s)",
    async (rateLimitSalt) => {
      await expect(verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
        DATABASE_URL: postgresqlUrl,
        SUPABASE_URL: "https://qleaves.supabase.co",
        SUPABASE_PRODUCT_IMAGE_BUCKET: "product-images",
        SUPABASE_SECRET_KEY: "sb_secret_test",
        RATE_LIMIT_SALT: rateLimitSalt,
      })).rejects.toMatchObject({
        stderr: expect.stringContaining("RATE_LIMIT_SALT"),
      });
    },
  );

  it.each([
    "VITE_DATABASE_URL",
    "VITE_SUPABASE_SECRET_KEY",
    "VITE_RATE_LIMIT_SALT",
  ])("rejects a server secret exposed through %s without printing its value", async (variable) => {
    const leakedValue = "do-not-print-this-secret-value";
    await expect(verifyDeploymentEnvironment({
      QLEAVES_DATABASE_PROVIDER: "postgresql",
      DATABASE_URL: postgresqlUrl,
      SUPABASE_URL: "https://qleaves.supabase.co",
      SUPABASE_PRODUCT_IMAGE_BUCKET: "product-images",
      SUPABASE_SECRET_KEY: "sb_secret_test",
      RATE_LIMIT_SALT: "production-test-rate-limit-salt-32-characters",
      [variable]: leakedValue,
    })).rejects.toMatchObject({
      stderr: expect.stringContaining(variable),
    });

    try {
      await verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
        DATABASE_URL: postgresqlUrl,
        SUPABASE_URL: "https://qleaves.supabase.co",
        SUPABASE_PRODUCT_IMAGE_BUCKET: "product-images",
        SUPABASE_SECRET_KEY: "sb_secret_test",
        RATE_LIMIT_SALT: "production-test-rate-limit-salt-32-characters",
        [variable]: leakedValue,
      });
    } catch (error) {
      expect(String((error as { stderr?: string }).stderr)).not.toContain(leakedValue);
    }
  });

  it("rejects a deployment without the Supabase project URL", async () => {
    await expect(
      verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
        DATABASE_URL: postgresqlUrl,
        SUPABASE_PRODUCT_IMAGE_BUCKET: "product-images",
        SUPABASE_SECRET_KEY: "sb_secret_test",
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("SUPABASE_URL must be set"),
    });
  });

  it("rejects a deployment without a product image bucket", async () => {
    await expect(
      verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
        DATABASE_URL: postgresqlUrl,
        SUPABASE_URL: "https://qleaves.supabase.co",
        SUPABASE_SECRET_KEY: "sb_secret_test",
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("SUPABASE_PRODUCT_IMAGE_BUCKET must be set"),
    });
  });

  it("rejects a deployment without a server-side Supabase key", async () => {
    await expect(
      verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
        DATABASE_URL: postgresqlUrl,
        SUPABASE_URL: "https://qleaves.supabase.co",
        SUPABASE_PRODUCT_IMAGE_BUCKET: "product-images",
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY must be set"),
    });
  });

  it("rejects a deployment without the explicit PostgreSQL provider", async () => {
    await expect(
      verifyDeploymentEnvironment({ DATABASE_URL: postgresqlUrl }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining(
        "QLEAVES_DATABASE_PROVIDER must be set to postgresql",
      ),
    });
  });

  it("rejects a deployment without a PostgreSQL database URL", async () => {
    await expect(
      verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("DATABASE_URL must be set"),
    });
  });

  it("rejects a non-PostgreSQL database URL", async () => {
    await expect(
      verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
        DATABASE_URL: "file:./dev.db",
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("DATABASE_URL must use postgresql://"),
    });
  });

  it.each([
    "postgresql://qleaves@localhost:6543/qleaves",
    "postgresql://your-user:replace-me@localhost:6543/qleaves",
  ])("rejects missing or placeholder database credentials without connecting (%s)", async (databaseUrl) => {
    await expect(
      verifyDeploymentEnvironment({
        QLEAVES_DATABASE_PROVIDER: "postgresql",
        DATABASE_URL: databaseUrl,
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("DATABASE_URL"),
    });
  });
});
