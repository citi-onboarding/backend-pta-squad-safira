import { Injectable } from '@angular/core';
import { NovoPedido } from '../models/pedido.model';

@Injectable({ providedIn: 'root' })
export class PedidoValidador {
  validar(dados: NovoPedido): string[] {
    const problemas: string[] = [];
    if (!dados.cliente?.trim()) problemas.push('Informe o cliente');
    if (dados.itens.length === 0) problemas.push('Inclua ao menos um item');
    return problemas;
  }
}
