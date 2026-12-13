// Documento que só é pedido em alguns casos: "(se tiver)", "(se rural)", "(se for ação judicial)"…
// Arquivo próprio, sem importações, porque a tela e o servidor usam.
const OPCIONAL = /\(se [^)]*\)/i;

/** Opcional pelo nome; vale também para listas antigas e documentos adicionados à mão. */
export const ehOpcional = (d: { nome: string }) => OPCIONAL.test(d.nome);
