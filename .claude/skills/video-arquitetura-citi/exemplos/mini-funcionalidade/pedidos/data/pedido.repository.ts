import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API } from '../config/api.config';
import { NovoPedido, Pedido } from '../models/pedido.model';

@Injectable({ providedIn: 'root' })
export class PedidoRepository {
  constructor(private readonly http: HttpClient) {}

  buscarTodos(): Observable<Pedido[]> {
    return this.http.get<Pedido[]>(`${API.base}/pedidos`);
  }

  salvar(dados: NovoPedido): Observable<Pedido> {
    return this.http.post<Pedido>(`${API.base}/pedidos`, dados);
  }
}
