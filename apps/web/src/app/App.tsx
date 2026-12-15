import { RouterProvider } from "react-router-dom";
import { Providers } from "./providers";
import { router } from "./router";
import { createBrowserLanguageLocation } from "./browser-language-location";

const browserLocation = createBrowserLanguageLocation(notify => router.subscribe(notify));

export function App() {
  return (
    <Providers browserLocation={browserLocation}>
      <RouterProvider router={router} />
    </Providers>
  );
}

