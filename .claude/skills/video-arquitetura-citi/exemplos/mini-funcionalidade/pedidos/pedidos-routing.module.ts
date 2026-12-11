import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { PedidoListaComponent } from './components/pedido-lista.component';
import { PedidoFormComponent } from './components/pedido-form.component';

const rotas: Routes = [
  { path: '', component: PedidoListaComponent },
  { path: 'novo', component: PedidoFormComponent },
];

@NgModule({
  imports: [RouterModule.forChild(rotas)],
  exports: [RouterModule],
})
export class PedidosRoutingModule {}
