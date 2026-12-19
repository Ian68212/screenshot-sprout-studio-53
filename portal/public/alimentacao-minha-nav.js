// Recover old native-app deep links without creating a redirect loop in the iframe.
(() => {
  if (window.self !== window.top) return;
  const params = new URLSearchParams(location.search);
  if (params.get("app") !== "1") return;
  const shell = params.get("retorno") === "admin" ? "/colaborador/painel/oficial/" : "/colaborador/oficial/";
  location.replace(shell + "?rh=refeicao");
})();
