import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createBrowserRouter, createMemoryRouter, MemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrowserLanguageLocation } from "../app/browser-language-location";
import { Seo } from "./Seo";
import { Providers } from "../app/providers";
import { Layout } from "./Layout";

describe("runtime localization", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
    document.body.dir = "ltr";
  });

  it("switches navigation and document direction including footer details", async () => {
    render(
      <Providers>
        <MemoryRouter>
          <Layout><p>Page</p></Layout>
        </MemoryRouter>
      </Providers>,
    );

    const languageSwitch = screen.getByTestId("language-toggle").querySelector("input");
    expect(languageSwitch).not.toBeNull();
    expect(languageSwitch).not.toBeChecked();
    expect(screen.getByText("EN")).toBeInTheDocument();
    expect(screen.getByText("AR")).toBeInTheDocument();
    expect(document.querySelector(".language-toggle")).toBeNull();
    expect(document.querySelector(".language-toggle__track")).toBeNull();
    expect(screen.getAllByRole("link", { name: "About us" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "About us" }).every((link) => link.getAttribute("href") === "/about")).toBe(true);
    expect(screen.getAllByRole("link", { name: "Services" }).every((link) => link.getAttribute("href") === "/services")).toBe(true);

    await userEvent.click(languageSwitch!);

    expect(languageSwitch).toBeChecked();
    expect(screen.getByRole("link", { name: "المتجر" })).toHaveAttribute("href", "/shop?lang=ar");
    expect(screen.getAllByRole("link", { name: "من نحن" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "من نحن" }).every((link) => link.getAttribute("href") === "/about?lang=ar")).toBe(true);
    expect(screen.getAllByRole("link", { name: "خدماتنا" }).every((link) => link.getAttribute("href") === "/services?lang=ar")).toBe(true);
    expect(document.documentElement).toHaveAttribute("lang", "ar");
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    expect(screen.getByTestId("site-footer")).toHaveAttribute("dir", "rtl");
    expect(screen.getByTestId("site-footer")).toHaveAttribute("lang", "ar");
    expect(screen.getByText("تأسست في 2018")).toBeInTheDocument();
    expect(screen.getByLabelText("QLeaves home")).toHaveAttribute("dir", "ltr");
  });

  it("restores the language and query state of each history entry on Back and Forward", async () => {
    localStorage.setItem("qleaves-language", "en");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ orderingEnabled: true }) }));
    const router = createMemoryRouter([{ path: "*", element: <Layout><p>Page</p></Layout> }], {
      initialEntries: ["/shop?category=indoor&page=2&lang=ar#plants"],
    });
    render(<Providers><RouterProvider router={router} /></Providers>);
    await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "ar"));
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    await userEvent.click(screen.getByTestId("language-toggle").querySelector("input")!);
    await waitFor(() => expect(router.state.location.search).toBe("?category=indoor&page=2"));
    expect(router.state.historyAction).toBe("PUSH");
    expect(router.state.location.hash).toBe("#plants");
    await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "en"));
    await act(async () => { await router.navigate(-1); });
    await waitFor(() => expect(router.state.location.search).toBe("?category=indoor&page=2&lang=ar"));
    expect(router.state.historyAction).toBe("POP");
    await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "ar"));
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    expect(localStorage.getItem("qleaves-language")).toBe("ar");
    await act(async () => { await router.navigate(1); });
    await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "en"));
    expect(router.state.location.search).toBe("?category=indoor&page=2");
    expect(router.state.location.hash).toBe("#plants");
    expect(document.documentElement).toHaveAttribute("dir", "ltr");
  });

  it("uses the actual browser history entry even when the router notification is delayed", async () => {
    const originalUrl = window.location.href;
    const originalState = window.history.state;
    const unsubscribe = vi.fn();
    try {
      window.history.replaceState({ key: "arabic" }, "", "/plants/plant?lang=ar");
      const location = createBrowserLanguageLocation(() => unsubscribe);
      // Deliberately keep the router one entry behind the native browser history.
      render(<Providers browserLocation={location}><MemoryRouter initialEntries={["/plants/plant?lang=ar"]}>
        <Layout><Seo title="Plant" description="Plant" path="/plants/plant" /><p>Plant</p></Layout>
      </MemoryRouter></Providers>);
      expect(document.documentElement).toHaveAttribute("lang", "ar");
      act(() => {
        window.history.replaceState({ key: "english" }, "", "/plants/plant");
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "en"));
      expect(document.documentElement).toHaveAttribute("dir", "ltr");
      await waitFor(() => expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/plants/plant"));
      act(() => {
        window.history.replaceState({ key: "arabic" }, "", "/plants/plant?lang=ar");
        const restored = new Event("pageshow");
        Object.defineProperty(restored, "persisted", { value: true });
        window.dispatchEvent(restored);
      });
      await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "ar"));
      expect(document.documentElement).toHaveAttribute("dir", "rtl");
      await waitFor(() => expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute("href", "https://qleaves.qa/plants/plant?lang=ar"));
      expect(localStorage.getItem("qleaves-language")).toBe("ar");
    } finally {
      cleanup();
      window.history.replaceState(originalState, "", originalUrl);
      document.querySelectorAll('[data-qleaves-seo]').forEach(node => node.remove());
    }
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("canonicalizes an initial legacy preference once and preserves public and private navigation", async () => {
    const originalUrl = window.location.href;
    const originalState = window.history.state;
    window.history.replaceState(null, "", "/shop?category=indoor&page=2#plants");
    localStorage.setItem("qleaves-language", "ar");
    const router = createBrowserRouter([{ path: "*", element: <Layout><p>Page</p></Layout> }]);
    const location = createBrowserLanguageLocation(notify => router.subscribe(notify));
    try {
      render(<Providers browserLocation={location}><RouterProvider router={router} /></Providers>);
      await waitFor(() => expect(router.state.location.search).toBe("?category=indoor&page=2&lang=ar"));
      expect(router.state.historyAction).toBe("REPLACE");
      expect(document.documentElement).toHaveAttribute("lang", "ar");
      expect(router.state.location.hash).toBe("#plants");
      await userEvent.click(screen.getByTestId("language-toggle").querySelector("input")!);
      await waitFor(() => expect(router.state.location.search).toBe("?category=indoor&page=2"));
      expect(router.state.historyAction).toBe("PUSH");
      await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "en"));
      await act(async () => { await router.navigate("/shop?category=indoor&page=2&lang=ar#plants"); });
      await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "ar"));
      await act(async () => { await router.navigate("/admin"); });
      expect(document.documentElement).toHaveAttribute("lang", "ar");
      await userEvent.click(screen.getByTestId("language-toggle").querySelector("input")!);
      expect(window.location.pathname).toBe("/admin");
      expect(document.documentElement).toHaveAttribute("lang", "en");
    } finally {
      cleanup();
      router.dispose();
      window.history.replaceState(originalState, "", originalUrl);
    }
  });
});
