/** URL snapshot for the real browser. Router notifications cover SPA pushes/replaces;
 * native traversal/restoration events also cover a delayed or missed router commit.
 * The initial legacy preference is available only until the first navigation. */
export function createBrowserLanguageLocation(subscribeRouter: (notify: () => void) => () => void, browser: Window = window) {
  const current = () => browser.location.pathname + browser.location.search + browser.location.hash;
  const entryKey = () => browser.history.state?.key ?? "default";
  const initialUrl = current();
  const initialKey = entryKey();
  let first = true;
  const getSnapshot = () => {
    const url = current();
    if (url !== initialUrl || entryKey() !== initialKey) first = false;
    return (first ? "1" : "0") + url;
  };
  const subscribe = (notify: () => void) => {
    const changed = () => { getSnapshot(); notify(); };
    const traversed = () => { first = false; notify(); };
    const restored = (event: PageTransitionEvent) => event.persisted ? traversed() : changed();
    const navigation = (browser as Window & { navigation?: EventTarget }).navigation;
    const unsubscribe = subscribeRouter(changed);
    browser.addEventListener("popstate", traversed);
    browser.addEventListener("pageshow", restored);
    // Chromium's Navigation API also reports history-entry changes before React Router commits.
    navigation?.addEventListener("currententrychange", changed);
    return () => {
      unsubscribe();
      browser.removeEventListener("popstate", traversed);
      browser.removeEventListener("pageshow", restored);
      navigation?.removeEventListener("currententrychange", changed);
    };
  };
  return { getSnapshot, subscribe };
}
export type BrowserLanguageLocation = ReturnType<typeof createBrowserLanguageLocation>;
