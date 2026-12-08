// Hub das ferramentas de PDF, agrupadas como no iLovePDF.
import { Link } from 'react-router-dom';
import { Icone } from '../components/icones';
import { Topo } from '../components/ui';
import { FERRAMENTAS_PDF, GRUPOS_PDF } from '../lib/ferramentasPdf';

export default function FerramentasPdf() {
  return (
    <>
      <Link to="/documentos" className="btn fantasma pequeno voltar"><Icone nome="seta-esq" tamanho={15} />Documentos</Link>
      <Topo titulo="Ferramentas de PDF" subtitulo="Juntar, dividir, comprimir, converter, assinar, proteger e tarjar. A maioria roda no seu computador, sem enviar o arquivo." />
      {GRUPOS_PDF.map((g) => (
        <section key={g} className="secao">
          <h3 className="pdf-grupo">{g}</h3>
          <div className="pdf-hub">
            {FERRAMENTAS_PDF.filter((f) => f.grupo === g).map((f) => (
              <Link key={f.id} to={`/ferramentas/${f.id}`} className="pdf-hub-item">
                <span className="icone-caixa"><Icone nome={f.icone} tamanho={20} /></span>
                <span>
                  <b>{f.titulo}</b>
                  <span className="mudo">{f.descricao}</span>
                  {f.onde === 'servidor' && <span className="pdf-hub-selo">convertido no servidor</span>}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
