import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { PedidoService } from '../services/pedido.service';
import { NovoPedido } from '../models/pedido.model';

@Component({
  selector: 'app-pedido-form',
  templateUrl: './pedido-form.component.html',
})
export class PedidoFormComponent {
  erro = '';

  constructor(private readonly servico: PedidoService, private readonly rota: Router) {}

  salvar(dados: NovoPedido): void {
    this.servico.criar(dados).subscribe({
      next: () => this.rota.navigate(['/pedidos']),
      error: (e) => (this.erro = e.message),
    });
  }
}
