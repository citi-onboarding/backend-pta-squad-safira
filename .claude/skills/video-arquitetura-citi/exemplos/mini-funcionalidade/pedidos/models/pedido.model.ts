export interface ItemPedido {
  produto: string;
  quantidade: number;
}

export interface Pedido {
  id: number;
  cliente: string;
  itens: ItemPedido[];
  criadoEm: string;
}

export type NovoPedido = Omit<Pedido, 'id' | 'criadoEm'>;
