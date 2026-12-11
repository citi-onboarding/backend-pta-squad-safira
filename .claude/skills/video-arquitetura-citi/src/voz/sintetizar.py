"""Gera um WAV por frase com o Piper, carregando o modelo uma unica vez.

Entrada (stdin, JSON): {"modelo": caminho.onnx, "escala": 1.0, "itens": [{"texto": "...", "saida": "x.wav"}]}
Saida (stdout): uma linha JSON por frase concluida.
"""
import json
import sys
import wave
import warnings

warnings.filterwarnings("ignore")

from piper_tts import PiperVoice, SynthesisConfig  # noqa: E402


def principal() -> int:
    # o Node envia UTF-8; no Windows sys.stdin seria cp1252 e os acentos virariam lixo
    pedido = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    voz = PiperVoice.load(pedido["modelo"])
    config = SynthesisConfig(
        length_scale=float(pedido.get("escala", 1.0)),
        noise_scale=float(pedido.get("ruido", 0.55)),
        noise_w_scale=float(pedido.get("ruido_largura", 0.4)),
    )
    for item in pedido["itens"]:
        with wave.open(item["saida"], "wb") as arquivo:
            voz.synthesize_wav(item["texto"], arquivo, syn_config=config)
        print(json.dumps({"saida": item["saida"]}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(principal())
