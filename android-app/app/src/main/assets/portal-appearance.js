(() => {
  if (location.origin !== "https://rodrinoxpro.com.br"
      || !location.pathname.startsWith("/colaborador/")
      || document.getElementById("rp-android-appearance")) return;

  const login = document.querySelector("main.login-panel > form.login-form");
  const attendance = document.querySelector(".work > main #items");
  if (!login && !attendance) return;

  const style = document.createElement("style");
  style.id = "rp-android-appearance";
  style.textContent = appearanceCss;
  document.head.append(style);

  if (login) {
    document.body.classList.add("rp-android-login");
    const brand = document.getElementById("login-brand");
    const photo = document.querySelector(".browser-shell > .hero-panel");
    if (brand && photo) photo.append(brand);
    const title = document.querySelector(".login-panel .welcome h1");
    if (title) title.textContent = "Entre na sua conta";
    const label = login.querySelector('label[for="email"]');
    if (label) label.textContent = "E-mail ou usuário";
    login.querySelector("#email")?.setAttribute("placeholder", "Digite seu e-mail ou usuário");
    login.querySelector("#senha")?.setAttribute("placeholder", "Digite sua senha");

  }

  if (attendance) {
    document.body.classList.add("rp-android-attendance");
    const decorateAttendance = () => {
      if (!attendance.classList.contains("ca-root")) return;
      const title = attendance.querySelector(".ca-mobile-top > strong");
      if (title?.textContent === "Rodrinox Pro" && !attendance.classList.contains("ca-mobile-chat")) {
        title.textContent = "Atendimento";
      }
      const tabs = attendance.querySelector(".ca-mobile-bottom");
      for (const button of tabs?.querySelectorAll("button[data-ca-mobile-tab]") ?? []) {
        button.setAttribute("aria-pressed", String(button.classList.contains("active")));
        for (const node of [...button.childNodes]) {
          if (node.nodeType === Node.TEXT_NODE) node.remove();
        }
      }
      const empty = attendance.querySelector(".ca-list > .ca-empty");
      if (empty?.textContent.trim().startsWith("Atendimento com identidade corporativa.")) {
        const heading = document.createElement("strong");
        heading.textContent = "Nenhum chat atribuído";
        const detail = document.createElement("span");
        detail.textContent = tabs?.querySelector('[data-ca-mobile-tab="fila"]')
          ? "Consulte a Fila para acompanhar novos atendimentos."
          : "As conversas atribuídas a você aparecem aqui.";
        empty.classList.add("rp-android-empty-chats");
        empty.replaceChildren(heading, detail);
      }
    };
    decorateAttendance();
    new MutationObserver(decorateAttendance).observe(attendance, { childList: true });
  }
})();
