from .models import Pedido
from .repository import PedidoRepository


class PedidoService:
    def __init__(self):
        self.repositorio = PedidoRepository()

    def listar(self):
        return [p.para_dict() for p in self.repositorio.todos()]

    def criar(self, dados):
        if not dados.get("cliente"):
            raise ValueError("Informe o cliente")
        pedido = Pedido(cliente=dados["cliente"], itens=dados.get("itens", []))
        return self.repositorio.salvar(pedido).para_dict()
