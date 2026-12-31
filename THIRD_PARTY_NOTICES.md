# 第三方声明 / Third-party notices

第三方代码、模型和素材保留各自的权利声明。本项目的 [MPL-2.0 授权范围](./LICENSING.md)不取代这些条款。下列链接可用于核对版本和来源。

Third-party components retain their own licenses. The client grant does not relicense external contributions, third-party materials, game assets or datasets.

## 代码、字体和模型 / Code, fonts and models

| 内容 / Material | 来源与适用许可 / Source and terms |
| --- | --- |
| 战绩分析适配 / Match analysis | [wnzzer/rank-analysis](https://github.com/wnzzer/rank-analysis/tree/3878348ed516252083d1fc3fde606affe0e2ce6c) · Copyright (c) 2024 wnzzer · [MIT](./public/third-party/rank-analysis-LICENSE.txt) |
| Anton Regular | Copyright 2020 The Anton Project Authors · [SIL Open Font License 1.1](./public/fonts/anton/OFL.txt) |
| PP-OCRv5 mobile detection · `det/inference.onnx` | [PaddleOCR model, matching iText ONNX conversion](https://huggingface.co/itextresearch/itext-PP-OCRv5_mobile_det_infer/blob/main/inference.onnx) · [Apache-2.0](./resources/paddleocr/rec-ko/LICENSE) |
| PP-OCRv5 mobile recognition · `rec/inference.onnx`, `rec/inference.yml` | [Matching iText ONNX model and dictionary](https://huggingface.co/itextresearch/itext-PP-OCRv5_mobile_rec_infer/tree/main) · [Apache-2.0](./resources/paddleocr/rec-ko/LICENSE) |
| Korean PP-OCRv5 · `rec-ko/inference.onnx`, `rec-ko/inference.yml` | [PaddlePaddle ONNX model and dictionary](https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/tree/main) · [Apache-2.0](./resources/paddleocr/rec-ko/LICENSE) |

以上模型路径相对于 `resources/paddleocr/`。以下为随库权重的 SHA-256，便于识别不同的 ONNX 转换版本。三个模型共用上表所链接的 Apache 2.0 条文。

| Model | SHA-256 |
| --- | --- |
| det | `1eb7b4f7ab657ebd1c66d5f79bca7497f29768a2e3c15e52daecbba1a8e4a039` |
| rec | `f2fb81dc0cf6bf07736e7422bab38c6636e776bc8b5bc8c8d3c7d7322cd8f3a9` |
| rec-ko | `92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08` |

## 运行时 / Runtime

- Electron 使用 MIT 许可。请保留 Electron 和 Chromium 随包提供的声明，包括 `LICENSES.chromium.html`（如适用）。
- 渲染进程包含 Vue、Vue Router、Vue I18n、Reka UI、Lucide、Firebase 等组件。每次正式构建由 Vite 从实际打包模块生成 `THIRD_PARTY_RENDERER.md`，随安装包放在 `licenses/` 目录。
- 主进程直接依赖的 axios、electron-store、electron-updater、fs-extra、koffi、onnxruntime-node、paddleocr、pinyin-match、ws 采用 MIT。sharp 采用 Apache-2.0。平台原生包还包含 [libvips](https://github.com/libvips/libvips) 等组件，须分别保留适用的 LGPL 等声明和对应源码获取方式。
- 具体版本见对应发布标签的 `package-lock.json`，各依赖及其二进制组件以各自的许可、版权声明和 NOTICE 为准。重新打包时请核对目标平台实际包含的组件。

Keep the Electron, Chromium, native library and npm package notices supplied with each build. The generated `licenses/THIRD_PARTY_RENDERER.md` covers bundled renderer dependencies. Check the release lockfile and platform-specific packages for additional terms and source availability obligations.

## 游戏内容与其他素材 / Game content and other assets

游戏图标、符文图像、游戏画面、截图样本、统计数据和客户端内置数据不属于本项目的源码许可。使用这些内容需另行核对对应权利人的授权。ARAMGG Score 字体和项目标志亦未随源代码授权。参见[品牌说明](./TRADEMARK.md)、[Riot 开发者政策](https://developer.riotgames.com/docs/lol)与 [Riot 法律声明](https://www.riotgames.com/en/legal)。

League of Legends and Riot Games are trademarks of Riot Games, Inc. ARAMGG is an independent project and is not endorsed by Riot Games or Tencent. No license to redistribute third-party game art, screenshots, statistics, client data, ARAMGG Score or project branding is granted by this repository’s code license.
