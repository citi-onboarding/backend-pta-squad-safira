from .models import Pedido


class PedidoRepository:
    def __init__(self):
        self._dados = []

    def todos(self):
        return list(self._dados)

    def salvar(self, pedido: Pedido) -> Pedido:
        pedido.id = len(self._dados) + 1
        self._dados.append(pedido)
        return pedido
