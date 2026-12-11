from dataclasses import dataclass, field, asdict


@dataclass
class Pedido:
    cliente: str
    itens: list = field(default_factory=list)
    id: int = 0

    def para_dict(self):
        return asdict(self)
