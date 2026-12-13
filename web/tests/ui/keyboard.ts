/** On macOS, WebKit uses Option+Tab to include buttons, links and radio controls. */
export function nextControlKey(browserName: string) {
  return browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
}
