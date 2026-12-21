// Apply the saved theme before the app and styles load. Keep the key and
// default in sync with ThemeContext; unavailable/invalid storage defaults light.
// The key changed from "moneyminds-theme" when the default became light: the old
// key holds "dark" for every earlier visitor, because the app saved its default.
(() => {
  let theme = "light";
  try {
    if (localStorage.getItem("moneyminds-theme-v2") === "dark") theme = "dark";
  } catch {
    // Storage can be disabled by browser privacy settings.
  }
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
})();
