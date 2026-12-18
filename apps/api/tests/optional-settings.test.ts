import { afterEach, describe, expect, it, vi } from "vitest";
import { optionalOrderingSetting } from "../src/modules/seo/optional-settings";

import * as pgPool from "../src/lib/pg-pool";
const connect = vi.fn();
function mockPool() {
  vi.spyOn(pgPool, "getPool").mockReturnValue({ connect } as unknown as ReturnType<typeof pgPool.getPool>);
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); connect.mockReset(); });

describe("optional ordering setting", () => {
  it("returns the stored setting and releases the connection", async () => {
    mockPool();
    const release = vi.fn();
    connect.mockResolvedValue({ release, query: vi.fn().mockResolvedValue({ rows: [{ orderingEnabled: true }] }) });
    expect(await optionalOrderingSetting()).toEqual({ orderingEnabled: true });
    expect(release).toHaveBeenCalledOnce();
  });

  it("returns null on database failure", async () => {
    mockPool();
    connect.mockRejectedValue(new Error("unavailable"));
    expect(await optionalOrderingSetting()).toBeNull();
  });

  it("bounds a delayed query and destroys only its checked-out connection", async () => {
    mockPool();
    vi.useFakeTimers();
    const release = vi.fn();
    let reject!: (error: Error) => void;
    connect.mockResolvedValue({ release, query: () => new Promise((_, fail) => { reject = fail; }) });
    const result = optionalOrderingSetting();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toBeNull();
    expect(release).toHaveBeenCalledExactlyOnceWith(true);
    reject(new Error("connection closed"));
    await Promise.resolve();
  });

  it("releases a connection acquired after the deadline", async () => {
    mockPool();
    vi.useFakeTimers();
    const release = vi.fn(), query = vi.fn();
    let acquire!: (value: unknown) => void;
    connect.mockReturnValue(new Promise(resolve => { acquire = resolve; }));
    const result = optionalOrderingSetting();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toBeNull();
    acquire({ release, query });
    await Promise.resolve();
    expect(release).toHaveBeenCalledOnce();
    expect(query).not.toHaveBeenCalled();
  });
});
