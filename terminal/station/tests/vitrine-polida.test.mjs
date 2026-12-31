import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const h = readFileSync(new URL('../site/vitrine/nova.html', import.meta.url), 'utf8');

test('vitrine polida (aprovada em 02/12/2026): sem os sinais de página feita por IA e com a ligação do nova.js', () => {
  assert.doesNotMatch(h, /Entenda-o/);
  // 31/12/2026 (Dante): o título do topo passa a falar das ferramentas (Fed, Copom, estrangeiro e insiders)
  assert.match(h, /<h1>Veja o que o Fed, o Copom, o gringo e o insider estão fazendo. Numa tela só.<\/h1>/);
  assert.equal((h.match(/class="nv-kicker"/g) || []).length, 1); // só o Momento da economia
  assert.doesNotMatch(h, /→<\/button>|→<\/span>/);
  assert.doesNotMatch(h, /nv-antes|class="nv-final"/);
  assert.match(h, /<!--ROBOTS-->/);
  for (const id of ['status-mercado', 'ponto-mercado', 'n-empresas', 'mosaico', 'momento-txt', 'exp-lista', 'tour', 'manchetes', 'fluxo', 'curva', 'ia-lista', 'modal', 'f-entrar', 'f-cad', 'pronto'])
    assert.ok(h.includes(`id="${id}"`), id);
});
