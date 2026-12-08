// Catálogo das ferramentas de PDF (como no iLovePDF): usado no hub, nas rotas e na Área de trabalho.
// Só textos e nomes: o código pesado (pdf-lib, pdf.js) carrega quando a ferramenta abre.

export type IdFerramentaPdf =
  | 'juntar' | 'dividir' | 'organizar' | 'remover' | 'extrair'
  | 'comprimir' | 'reparar'
  | 'imagens' | 'office'
  | 'pdfjpg' | 'pdfword' | 'pdftexto'
  | 'girar' | 'numeros' | 'marca' | 'cortar' | 'assinar'
  | 'proteger' | 'desbloquear' | 'tarjar';

export interface FerramentaPdfInfo {
  id: IdFerramentaPdf; titulo: string; descricao: string; icone: string;
  grupo: GrupoPdf;
  /** servidor: o arquivo vai até o servidor do Spartacus para converter e volta (não fica guardado) */
  onde: 'navegador' | 'servidor';
  tela: 'padrao' | 'organizar' | 'editor';
}

export type GrupoPdf = 'Organizar' | 'Otimizar' | 'Converter para PDF' | 'Converter de PDF' | 'Editar' | 'Segurança';
export const GRUPOS_PDF: GrupoPdf[] = ['Organizar', 'Otimizar', 'Converter para PDF', 'Converter de PDF', 'Editar', 'Segurança'];

export const FERRAMENTAS_PDF: FerramentaPdfInfo[] = [
  { id: 'juntar', grupo: 'Organizar', titulo: 'Juntar PDF', descricao: 'Una vários PDFs e imagens em um só arquivo, na ordem que quiser.', icone: 'camadas', onde: 'navegador', tela: 'padrao' },
  { id: 'dividir', grupo: 'Organizar', titulo: 'Dividir PDF', descricao: 'Separe por intervalos, a cada N páginas ou pelo limite de MB do PJe e do INSS.', icone: 'tesoura', onde: 'navegador', tela: 'padrao' },
  { id: 'organizar', grupo: 'Organizar', titulo: 'Organizar páginas', descricao: 'Veja as miniaturas, arraste para reordenar, gire ou apague páginas.', icone: 'reordenar', onde: 'navegador', tela: 'organizar' },
  { id: 'remover', grupo: 'Organizar', titulo: 'Remover páginas', descricao: 'Tire páginas em branco ou que não devem ir para o processo.', icone: 'lixeira', onde: 'navegador', tela: 'padrao' },
  { id: 'extrair', grupo: 'Organizar', titulo: 'Extrair páginas', descricao: 'Gere um PDF novo só com as páginas escolhidas.', icone: 'copiar', onde: 'navegador', tela: 'padrao' },
  { id: 'comprimir', grupo: 'Otimizar', titulo: 'Comprimir PDF', descricao: 'Reduza o tamanho de digitalizações e fotos para protocolar.', icone: 'comprimir', onde: 'navegador', tela: 'padrao' },
  { id: 'reparar', grupo: 'Otimizar', titulo: 'Reparar PDF', descricao: 'Conserte o PDF que não abre ou que o PJe recusa.', icone: 'config', onde: 'servidor', tela: 'padrao' },
  { id: 'imagens', grupo: 'Converter para PDF', titulo: 'JPG/foto para PDF', descricao: 'Fotos de RG, comprovantes e laudos viram um PDF. No celular, tire a foto na hora.', icone: 'imagem', onde: 'navegador', tela: 'padrao' },
  { id: 'office', grupo: 'Converter para PDF', titulo: 'Word, Excel ou PowerPoint para PDF', descricao: 'Converta .docx, .doc, .xlsx, .pptx, .odt, .rtf e .txt em PDF.', icone: 'documentos', onde: 'servidor', tela: 'padrao' },
  { id: 'pdfjpg', grupo: 'Converter de PDF', titulo: 'PDF para JPG', descricao: 'Cada página vira uma imagem (JPG ou PNG), num .zip.', icone: 'imagem', onde: 'navegador', tela: 'padrao' },
  { id: 'pdfword', grupo: 'Converter de PDF', titulo: 'PDF para Word', descricao: 'Transforme o PDF em .docx para editar. Funciona melhor em PDF com texto (não digitalizado).', icone: 'editar', onde: 'servidor', tela: 'padrao' },
  { id: 'pdftexto', grupo: 'Converter de PDF', titulo: 'PDF para texto', descricao: 'Copie o texto de sentenças e decisões, página por página.', icone: 'lista', onde: 'navegador', tela: 'padrao' },
  { id: 'girar', grupo: 'Editar', titulo: 'Girar PDF', descricao: 'Desvire páginas digitalizadas de lado ou de cabeça para baixo.', icone: 'recarregar', onde: 'navegador', tela: 'padrao' },
  { id: 'numeros', grupo: 'Editar', titulo: 'Numerar páginas', descricao: 'Ponha o número em cada página, como "3 de 20".', icone: 'lista-num', onde: 'navegador', tela: 'padrao' },
  { id: 'marca', grupo: 'Editar', titulo: 'Marca-d\'água', descricao: 'Escreva "CÓPIA", "CONFIDENCIAL" ou outro texto atravessado nas páginas.', icone: 'olho', onde: 'navegador', tela: 'padrao' },
  { id: 'cortar', grupo: 'Editar', titulo: 'Cortar margens', descricao: 'Tire bordas pretas e sobras de digitalização.', icone: 'tesoura', onde: 'navegador', tela: 'padrao' },
  { id: 'assinar', grupo: 'Editar', titulo: 'Assinar PDF', descricao: 'Desenhe ou envie a imagem da assinatura e posicione na página.', icone: 'assinatura', onde: 'navegador', tela: 'editor' },
  { id: 'proteger', grupo: 'Segurança', titulo: 'Proteger com senha', descricao: 'Só abre quem souber a senha (criptografia AES-256).', icone: 'chave', onde: 'servidor', tela: 'padrao' },
  { id: 'desbloquear', grupo: 'Segurança', titulo: 'Desbloquear PDF', descricao: 'Tire a senha de um PDF (é preciso saber a senha).', icone: 'olho-fechado', onde: 'servidor', tela: 'padrao' },
  { id: 'tarjar', grupo: 'Segurança', titulo: 'Tarjar dados (LGPD)', descricao: 'Cubra CPF, endereço e dados de terceiros com tarja preta que não sai.', icone: 'limpar-formato', onde: 'navegador', tela: 'editor' },
];

export const infoPdf = (id: string) => FERRAMENTAS_PDF.find((f) => f.id === id);
