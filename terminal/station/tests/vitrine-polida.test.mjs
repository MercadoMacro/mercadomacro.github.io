import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { polirVitrine } from '../src/index.js';

const nova = readFileSync(new URL('../site/vitrine/nova.html', import.meta.url), 'utf8').replace('<!--ROBOTS-->', 'index, follow, max-image-preview:large');

test('vitrine polida: tira os sinais de página feita por IA e mantém a ligação com o nova.js', () => {
  const h = polirVitrine(nova);
  assert.match(h, /noindex/);
  assert.doesNotMatch(h, /Entenda-o/);
  assert.match(h, /<h1>O mercado inteiro numa só tela, explicado em português<\/h1>/);
  assert.equal((h.match(/class="nv-kicker"/g) || []).length, 1); // só o Momento da economia
  assert.doesNotMatch(h, /→<\/button>|→<\/span>/);
  assert.doesNotMatch(h, /nv-antes|class="nv-final"/);
  assert.doesNotMatch(h, /<b>Ao vivo<\/b>/);
  // tudo o que o nova.js procura continua na página
  for (const id of ['status-mercado', 'ponto-mercado', 'n-empresas', 'mosaico', 'momento-txt', 'exp-lista', 'tour', 'manchetes', 'fluxo', 'curva', 'ia-lista', 'modal', 'f-entrar', 'f-cad', 'pronto'])
    assert.ok(h.includes(`id="${id}"`), id);
  assert.equal((h.match(/data-ir="cadastrar"/g) || []).length, (nova.match(/data-ir="cadastrar"/g) || []).length - 2); // saíram 2 botões repetidos
});
