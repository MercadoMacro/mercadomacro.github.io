import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailCanonico, mesmaPessoa } from '../src/assinatura.js';

test('Gmail ignora pontos e +; outros provedores só o +', () => {
  assert.equal(emailCanonico('Joao.Silva+teste@Gmail.com'), 'joaosilva@gmail.com');
  assert.equal(emailCanonico('j.o.a.o.silva@googlemail.com'), 'joaosilva@gmail.com');
  assert.equal(emailCanonico('joao.silva+2@hotmail.com'), 'joao.silva@hotmail.com');
});
test('mesma pessoa por e-mail ou celular', () => {
  assert.ok(mesmaPessoa({ email: 'joaosilva@gmail.com' }, { email: 'joao.silva+x@gmail.com' }));
  assert.ok(mesmaPessoa({ email: 'a@x.com', celular: '+55 11 91234-5678' }, { email: 'b@y.com', celular: '+5511912345678' }));
  assert.ok(!mesmaPessoa({ email: 'a@x.com', celular: '' }, { email: 'b@y.com', celular: '' }));
  assert.ok(!mesmaPessoa({ email: 'joao.silva@hotmail.com' }, { email: 'joaosilva@hotmail.com' }));
});
