import { Component, OnInit } from '@angular/core';
import { PedidoService } from '../services/pedido.service';
import { Pedido } from '../models/pedido.model';

@Component({
  selector: 'app-pedido-lista',
  templateUrl: './pedido-lista.component.html',
})
export class PedidoListaComponent implements OnInit {
  pedidos: Pedido[] = [];
  carregando = true;

  constructor(private readonly servico: PedidoService) {}

  ngOnInit(): void {
    this.servico.listar().subscribe((lista) => {
      this.pedidos = lista;
      this.carregando = false;
    });
  }
}
