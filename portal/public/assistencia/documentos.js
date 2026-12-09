// Apenas cartões visíveis solicitam a primeira página. O link do PDF continua disponível durante a leitura.
const base = "/colaborador/api/assistencia-tecnica/leitor/";
let biblioteca;
let ativos = 0;
const fila = [];
const urls = new WeakMap();

async function pintar(link, url) {
  biblioteca ??= import(base + "pdf.min.mjs").catch((error) => {
    biblioteca = null;
    throw error;
  });
  const pdfjs = await biblioteca;
  pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
  if (!link.isConnected) return;
  const tarefa = pdfjs.getDocument({
    url,
    isEvalSupported: false,
    useSystemFonts: true,
    useWasm: false,
    stopAtErrors: true,
  });
  try {
    const documento = await tarefa.promise;
    if (!link.isConnected) return;
    const pagina = await documento.getPage(1);
    const normal = pagina.getViewport({ scale: 1 });
    const viewport = pagina.getViewport({
      scale: Math.min(360 / normal.width, 260 / normal.height),
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await pagina.render({ canvas, viewport }).promise;
    if (link.isConnected) link.replaceChildren(canvas);
  } finally {
    await tarefa.destroy();
  }
}
function processar() {
  while (ativos < 2 && fila.length) {
    const link = fila.shift();
    if (!link.isConnected) continue;
    ativos++;
    pintar(link, urls.get(link))
      .catch(() => {
        link.textContent = "Abrir primeira página";
      })
      .finally(() => {
        ativos--;
        processar();
      });
  }
}
const observador = new IntersectionObserver(
  (entradas) => {
    for (const entrada of entradas) {
      if (!entrada.isIntersecting) continue;
      observador.unobserve(entrada.target);
      fila.push(entrada.target);
    }
    processar();
  },
  { rootMargin: "160px" },
);

export function miniaturaPdf(link, url) {
  link.textContent = "Ver primeira página";
  link.setAttribute("aria-label", link.title || "Visualizar PDF");
  urls.set(link, url);
  observador.observe(link);
}
export function liberarMiniaturas(area) {
  for (const link of area.querySelectorAll("a.paper")) observador.unobserve(link);
}
