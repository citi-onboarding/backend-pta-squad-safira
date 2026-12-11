from flask import Blueprint, jsonify, request

from .service import PedidoService

bp = Blueprint("pedidos", __name__, url_prefix="/pedidos")
servico = PedidoService()


@bp.get("/")
def listar():
    return jsonify(servico.listar())


@bp.post("/")
def criar():
    pedido = servico.criar(request.get_json())
    return jsonify(pedido), 201
