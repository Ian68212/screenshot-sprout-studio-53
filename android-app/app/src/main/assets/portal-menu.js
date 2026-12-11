(() => {
  if (location.origin !== "https://rodrinoxpro.com.br"
      || !location.pathname.startsWith("/colaborador/")) return;
  const sidebar = document.querySelector(".shell > .side");
  const toggle = document.getElementById("menuToggle");
  if (!sidebar || !toggle || document.getElementById("rp-android-menu-backdrop")) return;

  const mobile = matchMedia("(max-width: 780px)");
  const backdrop = document.createElement("div");
  backdrop.id = "rp-android-menu-backdrop";
  backdrop.setAttribute("aria-hidden", "true");
  backdrop.style.cssText = "position:fixed;inset:0;z-index:7999;background:transparent;";
  backdrop.hidden = true;
  document.body.append(backdrop);

  function syncBackdrop() {
    backdrop.hidden = !mobile.matches || !sidebar.classList.contains("open");
  }

  function closeMenu() {
    sidebar.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    syncBackdrop();
  }

  new MutationObserver(syncBackdrop).observe(sidebar, { attributes: true, attributeFilter: ["class"] });
  mobile.addEventListener("change", syncBackdrop);
  window.addEventListener("click", event => {
    if (backdrop.hidden || toggle.contains(event.target)) return;
    const headerLogo = event.target.closest(".top .rp-mobile-brand");
    const drawerLogo = event.target.closest(".side .brand");
    if (!headerLogo && !drawerLogo && sidebar.contains(event.target)) return;

    // O primeiro toque fora do menu só fecha o painel, inclusive sobre um iframe.
    event.preventDefault();
    event.stopImmediatePropagation();
    closeMenu();
  }, true);
  syncBackdrop();
})();
