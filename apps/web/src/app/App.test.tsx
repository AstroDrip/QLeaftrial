import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
afterEach(cleanup);
vi.mock("./features/catalog/product-api", () => ({ productApi: { list: vi.fn(), detail: vi.fn(), filters: vi.fn() } }));
describe("App", () => { it("renders the QLeaves landmark and brand link", () => { render(<App />); expect(screen.getByRole("main")).toBeInTheDocument(); const home = screen.getByRole("link", { name: /QLeaves home/i }); expect(home.querySelector("img")).toHaveAttribute("src", "/brand/qleaves-logo-life-in-every-leaf.png"); }); });
