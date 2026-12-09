const dialogo = document.querySelector("dialog"),
  foto = dialogo.querySelector("img");
const imagens = [...document.querySelectorAll("a.foto")].filter(
  (a, i, list) => list.findIndex((b) => b.getAttribute("href") === a.getAttribute("href")) === i,
);
let posicao = 0;
function mostrar(i) {
  posicao = (i + imagens.length) % imagens.length;
  const link = imagens[posicao];
  foto.src = link.getAttribute("href");
  foto.alt = link.getAttribute("aria-label");
  document.getElementById("posicao").textContent = posicao + 1 + " de " + imagens.length;
}
document.addEventListener("click", (evento) => {
  const link = evento.target.closest("a.foto");
  if (!link || evento.ctrlKey || evento.metaKey) return;
  evento.preventDefault();
  mostrar(imagens.findIndex((a) => a.getAttribute("href") === link.getAttribute("href")));
  dialogo.showModal();
});
document.getElementById("anterior").onclick = () => mostrar(posicao - 1);
document.getElementById("proxima").onclick = () => mostrar(posicao + 1);
document.getElementById("fechar").onclick = () => dialogo.close();
document.getElementById("imprimir").onclick = () => window.print();
dialogo.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") mostrar(posicao - 1);
  if (e.key === "ArrowRight") mostrar(posicao + 1);
});
dialogo.addEventListener("close", () => foto.removeAttribute("src"));
