import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PedidosRoutingModule } from './pedidos-routing.module';
import { PedidoListaComponent } from './components/pedido-lista.component';
import { PedidoFormComponent } from './components/pedido-form.component';

@NgModule({
  declarations: [PedidoListaComponent, PedidoFormComponent],
  imports: [CommonModule, PedidosRoutingModule],
})
export class PedidosModule {}
