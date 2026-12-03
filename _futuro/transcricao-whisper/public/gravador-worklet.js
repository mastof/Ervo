// Processador de áudio do gravador da consulta: repassa as amostras do microfone para a página
// (que reduz para 16 kHz e corta em trechos). Roda na thread de áudio do navegador.
class Captura extends AudioWorkletProcessor {
  process(entradas) {
    const canal = entradas[0]?.[0];
    if (canal?.length) this.port.postMessage(canal.slice(0));
    return true;
  }
}
registerProcessor('captura-consulta', Captura);
