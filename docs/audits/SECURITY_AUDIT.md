# QLeaves security review

Review references include the [OWASP Top 10](https://owasp.org/projects/top-ten), [ASVS](https://asvs.owasp.org/), and the [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/). This is a source and local test review. It does not certify a live deployment.

The repeat production dependency audit after the same-major React Router upgrade and cross-spawn lock refresh reports zero critical and four high package findings, all on the Prisma CLI dependency chain. This does not close the test-toolchain findings in the full audit.

| Severity and scope | Evidence and treatment |
| --- | --- |
| Critical, Windows toolchain, remediated | The dependency audit flagged cross-spawn. The lockfile resolved 7.1.2 with a patched 7.1.x override. The repeat production advisory query no longer lists it. [Advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) |
| High, browser dependency | React Router was upgraded within major 7. This app uses client-side routing and serves a prebuilt SPA. [Router advisories](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f) |
| High, Prisma toolchain | npm reports Prisma CLI dependencies deepmerge-ts and effect. The proposed automated fix changes the Prisma major version. The runtime uses generated clients and the PostgreSQL adapter. Rehearse the major upgrade and review the deployed dependency closure before approval. [deepmerge-ts](https://github.com/advisories/GHSA-ggr8-5vv4-36mx), [Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw) |
| Critical/high, test toolchain | Vitest, tinypool, mocker and ws have open audit findings. Test tooling should run only on trusted source and isolated local or CI networks. The fixes need a separately verified toolchain upgrade. [Vitest](https://github.com/advisories/GHSA-82fw-gwwq-j7x9), [tinypool](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3) |
| Medium, browser policy | CSP remains report-only in Vercel and the standalone server. Compare reports for static assets, MapLibre workers and Supabase uploads before enforcement. HTTPS cookie behavior and origin validation need a Render staging pass. |
| Medium, invoice privacy | Signed invoice links return customer delivery information. The route uses no-store, noindex and rate limits. Tokens are derived without a per-link expiry. Avoid putting invoice URLs or order bodies in logs or QA artifacts. |
| Existing controls | Argon2 password verification, DB session expiry and revocation, HttpOnly cookies, origin checks on admin mutations and persistent throttling. Order payment status accepts authenticated admin actions. The transfer reference is optional, validated, excluded from public order responses and does not affect verification. |
| Media | Signed admin-only uploads, limited sizes, file signature checks and staged finalization are retained. Run storage tests with an isolated Supabase bucket before release. |

Staging must use separate credentials, test recipients, data and storage. Verify cloud access, HTTPS, CORS and cookie behavior, cron authentication, storage object access, provider configuration and redacted logging before production approval.
