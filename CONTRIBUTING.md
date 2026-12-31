# 参与 ARAMGG 客户端 / Contributing

## 提交前

- 先查阅[许可范围和历史贡献例外](./LICENSING.md)。提交新的原创代码时，你保留著作权，并确认有权按 [MPL-2.0](./LICENSE) 提供这些代码。此约定不追溯适用于早期 PR。
- 改动已有第三方内容时保留原声明。在 PR 中附上来源、版本、许可和修改范围，必要时更新[第三方声明](./THIRD_PARTY_NOTICES.md)。不要将他人代码、游戏素材或模型重新标为自己的 MPL 代码。
- 新增独立源码文件时可使用 `SPDX-License-Identifier: MPL-2.0` 注释。已有其他许可或授权不明的文件不要批量加头。
- 不要提交 API Key、LCU 凭据、个人对局数据或含玩家身份的日志。OCR 测试请使用有权分享的样本，隐去账号和识别信息。

## 开发与验证

按 [README](./README.md#本地开发) 准备环境。代码改动请运行以下检查，并说明实际验证的平台和仍未覆盖的场景。

```sh
npm run test:unit
npm run lint
npm run type-check
npm run build
```

OCR 改动另跑 `npm run test:augment-ocr`。macOS 的 Electron 自动化遵循 [AGENTS.md](./AGENTS.md) 中的隔离启动要求。界面改动请附截图并同步相关语言。文档改动请检查相对链接和示例。

提交 PR 时简述用户遇到的问题、解决方式和验证结果。涉及托管接口或品牌展示的改动，请核对 [API 条款](./API_TERMS.md)和[品牌说明](./TRADEMARK.md)。

## English

You retain copyright in your original code. By submitting new code for inclusion, you confirm that you have permission to contribute it under [MPL-2.0](./LICENSE). This applies prospectively. See the [scope and exceptions](./LICENSING.md) for earlier contributions. Preserve upstream notices and identify the source, version, license and changes for third-party material.

Follow the [development guide](./README.en.md#develop-locally). Describe the problem, change, platforms tested and any remaining gaps. Use authorized fixtures and redact player information. Never include credentials, account identifiers or private logs in patches or public reports.
