# Instalação por USB — teste Samsung
O projeto fonte NÃO é um instalador. Samsung não aceita WGT comum pelo USB de TVs de consumo. A ferramenta oficial USB Demo Packaging Tool do Seller Office pode converter um WGT assinado em TMG + licença, exclusivamente nos termos autorizados pela Samsung.
1. Confirmar modelo da TV e compatibilidade.
2. Obter perfil de assinatura Samsung válido e gerar WGT no Tizen Studio.
3. Acessar https://seller.samsungapps.com/tv/ com conta autorizada, verificar disponibilidade da ferramenta e revisar os termos.
4. Gerar TMG e licença pelo serviço oficial. Não renomear APK/WGT para TMG.
5. Copiar os arquivos fornecidos para userwidget no pendrive segundo o procedimento oficial e testar no aparelho.
6. Abrir o aplicativo e parear pelo PIN. A operação posterior é via HTTPS pela nuvem; não requer rede local compartilhada.
Não publicar pacotes de demonstração ou licenças em URLs públicas sem autorização expressa de distribuição. Não versionar certificados privados. A Samsung não suporta inicialização automática de apps USB demo ao ligar a TV.
Referência: https://developer.samsung.com/smarttv/develop/faq/application-installation.html
