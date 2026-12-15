export function observeSpaNavigation(onNavigation: () => void): void {
  const navigationState = { lastUrl: location.href };

  function handleNavigation(): void {
    if (navigationState.lastUrl === location.href) {
      return;
    }

    navigationState.lastUrl = location.href;
    onNavigation();
  }

  function wrapHistoryMethod(methodName: "pushState" | "replaceState"): void {
    if (typeof history === "undefined") {
      return;
    }

    const original = history[methodName];

    if (typeof original !== "function") {
      return;
    }

    history[methodName] = function (
      this: History,
      ...args: Parameters<History["pushState"]>
    ): void {
      Reflect.apply(original, this, args);
      handleNavigation();
    };
  }

  wrapHistoryMethod("pushState");
  wrapHistoryMethod("replaceState");

  if (typeof window.addEventListener === "function") {
    globalThis.addEventListener("popstate", handleNavigation);
  }
}
