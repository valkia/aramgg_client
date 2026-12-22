# Korean PP-OCRv5 mobile recognition

The unchanged [ONNX model and character dictionary](https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/tree/main) are provided by PaddlePaddle under the [Apache License 2.0](./LICENSE).

The client reads one Korean title per detected card. The other languages use the existing detector and recognizer. Update the model and dictionary together and check their SHA-256 digests in `scripts/after-pack.cjs` before packaging.
