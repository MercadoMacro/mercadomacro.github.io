import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('e-mail temporário é recusado no cadastro', () => {
  const s = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const lista = s.match(/const DOMINIOS_TEMPORARIOS = new Set\(\(([\s\S]*?)\)\.split/)[1];
  assert.match(lista, /tuamaeaquelaursa\.com/);
  assert.match(s, /if \(emailTemporario\(email\)\) return json/);
});
test('teste grátis: uma vez por aparelho', () => {
  const s = readFileSync(new URL('../src/assinatura.js', import.meta.url), 'utf8');
  assert.match(s, /podeGratis\(env, conta, req\)\)\) return json/);
  assert.match(s, /Set-Cookie': `\$\{COOKIE_TESTE\}=1/);
});
