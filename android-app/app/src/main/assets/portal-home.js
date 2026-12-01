(() => {
  if (location.origin !== "https://rodrinoxpro.com.br"
      || !location.pathname.startsWith("/colaborador/")
      || document.getElementById("rp-android-home-style")) return;

  const hero = document.querySelector(".work > main > #hero");
  const heroText = hero?.querySelector(".heroText");
  const home = document.querySelector(".work > main > #home");
  const shortcuts = home?.querySelector(".features");
  if (!heroText || !shortcuts) return;

  const stylesheet = document.createElement("style");
  stylesheet.id = "rp-android-home-style";
  stylesheet.textContent = homeCss;
  document.head.append(stylesheet);

  const heading = document.createElement("h2");
  heading.className = "rp-home-heading";
  heading.textContent = "Acesso rápido";
  shortcuts.before(heading);

  const label = document.createElement("span");
  label.className = "rp-android-portal-label";
  label.textContent = "Portal do colaborador";
  heroText.prepend(label);
  hero.classList.add("rp-android-hero");
  home.classList.add("rp-android-home");
})();
