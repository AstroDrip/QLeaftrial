import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { Layout } from "../components/Layout";
import { Providers, useSiteLanguage } from "./providers";

afterEach(() => {
  cleanup();
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
  document.body.dir = "ltr";
});

function LanguageProbe() {
  const { language, isArabic } = useSiteLanguage();
  return <p>{`${language}:${isArabic ? "rtl" : "ltr"}`}</p>;
}

describe("Arabic homepage language selection", () => {
  it("keeps /ar Arabic when selected from the English homepage", async () => {
    const user = userEvent.setup();
    const originalUrl = window.location.href;
    const originalState = window.history.state;
    const originalPreference = localStorage.getItem("qleaves-language");
    const memoryRouter = createMemoryRouter([{ path: "*", element: <Layout><LanguageProbe /></Layout> }], { initialEntries: ["/"] });
    try {
      window.history.replaceState(originalState, "", "/");
      localStorage.setItem("qleaves-language", "en");
      render(<Providers><RouterProvider router={memoryRouter} /></Providers>);
      expect(screen.getByText("en:ltr")).toBeInTheDocument();
      await user.click(screen.getByTestId("language-toggle").querySelector("input")!);
      await waitFor(() => expect(memoryRouter.state.location.pathname).toBe("/ar"));
      expect(screen.getByText("ar:rtl")).toBeInTheDocument();
      expect(document.documentElement).toHaveAttribute("lang", "ar");
      expect(document.documentElement).toHaveAttribute("dir", "rtl");
    } finally {
      cleanup();
      memoryRouter.dispose();
      window.history.replaceState(originalState, "", originalUrl);
      if (originalPreference === null) localStorage.removeItem("qleaves-language");
      else localStorage.setItem("qleaves-language", originalPreference);
    }
  });
  it("treats a direct /ar visit as Arabic without requiring a lang query parameter", () => {
    const originalUrl = window.location.href;
    const originalState = window.history.state;
    const originalPreference = localStorage.getItem("qleaves-language");
    const memoryRouter = createMemoryRouter([{ path: "/ar", element: <LanguageProbe /> }], { initialEntries: ["/ar"] });
    try {
      window.history.replaceState(originalState, "", "/ar");
      render(<Providers><RouterProvider router={memoryRouter} /></Providers>);
      expect(screen.getByText("ar:rtl")).toBeInTheDocument();
      expect(document.documentElement).toHaveAttribute("lang", "ar");
      expect(document.documentElement).toHaveAttribute("dir", "rtl");
    } finally {
      cleanup();
      memoryRouter.dispose();
      window.history.replaceState(originalState, "", originalUrl);
      if (originalPreference === null) localStorage.removeItem("qleaves-language");
      else localStorage.setItem("qleaves-language", originalPreference);
    }
  });
});
