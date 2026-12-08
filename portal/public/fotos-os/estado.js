const estado = document.getElementById("situacao");
async function atualizar() {
  try {
    const response = await fetch("/colaborador/api/bling/ordens-servico/conexao-fotos", { cache: "no-store" });
    if (!response.ok) throw Error();
    const data = await response.json();
    estado.textContent = data.estacaoRecente
      ? "O computador de envio da empresa está consultando a fila. A equipe já pode anexar as fotos no portal."
      : "O portal ainda não detectou um computador de envio ativo. Siga os passos abaixo em um único computador da empresa.";
  } catch { estado.textContent = "Entre no portal da Rodrinox com permissão de editar ordens para consultar a conexão."; }
}
atualizar();
setInterval(atualizar, 15000);
