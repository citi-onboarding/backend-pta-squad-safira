import { Injectable } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { PedidoRepository } from '../data/pedido.repository';
import { PedidoValidador } from './pedido-validador.service';
import { NovoPedido, Pedido } from '../models/pedido.model';

@Injectable({ providedIn: 'root' })
export class PedidoService {
  constructor(
    private readonly repositorio: PedidoRepository,
    private readonly validador: PedidoValidador,
  ) {}

  listar(): Observable<Pedido[]> {
    return this.repositorio.buscarTodos();
  }

  criar(dados: NovoPedido): Observable<Pedido> {
    const problemas = this.validador.validar(dados);
    if (problemas.length > 0) {
      return throwError(() => new Error(problemas.join('; ')));
    }
    return this.repositorio.salvar(dados);
  }
}
