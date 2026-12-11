import { PedidoValidador } from './services/pedido-validador.service';

describe('PedidoValidador', () => {
  it('rejeita pedido sem cliente', () => {
    expect(new PedidoValidador().validar({ cliente: '', itens: [] }).length).toBe(2);
  });
});
