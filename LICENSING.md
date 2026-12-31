# ARAMGG 客户端许可范围 / Client licensing

**SPDX-License-Identifier: MPL-2.0** · [完整条文 / License text](./LICENSE) · [Mozilla FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)

## 哪些代码可用

从包含本声明的版本起，维护者将其有权授权的 ARAMGG 桌面客户端原创源码按 Mozilla Public License 2.0 授权。适用范围包括 `src/`、`native/`、`scripts/`、`tests/` 中的程序代码，以及构建配置、安装脚本和工作流。下表的历史贡献及另有权利声明的内容除外。本声明在仓库根目录集中提供 [MPL 附件 A](./LICENSE) 所述的许可通知。

**以下历史贡献未确认可按 MPL-2.0 授权，明确排除在本次授权之外。** 例外覆盖对应 PR 中外部作者的原创部分，包括后续移动、改名或保留在混合文件中的部分。链接可用于核对原始变更。合并和公开展示均不代表作者同意改用 MPL。

| PR | 贡献者 / Contributor | 变更 / Changes | 合并记录 / Merge |
| --- | --- | --- | --- |
| [#13](https://github.com/valkia/aramgg_client/pull/13/files) | JhonTitor6 | 运行时与英雄详情 / Runtime and champion details | [ebedf76](https://github.com/valkia/aramgg_client/commit/ebedf76cd9928572e59a047460b20c5af7deae01) |
| [#15](https://github.com/valkia/aramgg_client/pull/15/files) | lzcook | 海克斯排序 / Augment ranking | [5858229](https://github.com/valkia/aramgg_client/commit/5858229b3a8ff49f27269401df7e4fe06acddb29) |
| [#20](https://github.com/valkia/aramgg_client/pull/20/files) | Ironieser | macOS 移植 / macOS port | [8d770ba](https://github.com/valkia/aramgg_client/commit/8d770bad3035cf43f3e80fd5a11072191fd07cac) |
| [#22](https://github.com/valkia/aramgg_client/pull/22/files) | Ironieser | 局内速查与快捷键 / In-game guide and shortcut | [fb36b68](https://github.com/valkia/aramgg_client/commit/fb36b68f7d177ea73821f2cd8ac90c87d70c79d7) |

仓库及包元数据中的 MPL 标记指上述可授权源码。**仅凭这份许可证不能推定可再分发整包**。复用涉及例外的代码前，请核实已有授权，取得所需许可或排除相关内容。其他权利人已经授予的权利保持不变。

- [第三方组件和素材](./THIRD_PARTY_NOTICES.md)分别遵循其自身条款。游戏素材、模型权重、数据集、截图、字体、赞赏码等不因与代码一同打包而适用 MPL。
- [品牌和标志](./TRADEMARK.md)以及[托管 API、MCP 与数据服务](./API_TERMS.md)另行说明。独立服务端实现不在本仓库授权范围内。
- MPL 允许商用。向他人分发受 MPL 覆盖的源码或可执行版本时，应保留适用的许可和版权声明，按 MPL 提供受覆盖部分的对应源码，并告知接收者如何获取。修改原文件或把受覆盖代码复制到新文件，仍需遵守 MPL。独立编写且不包含受覆盖代码的新文件可另行许可。

## 怎样找到对应源码

在客户端查看版本号，在 [GitHub Releases](https://github.com/valkia/aramgg_client/releases) 找到完全相同的 `v<版本号>`，下载该版本的 **Source code (zip)** 或 **Source code (tar.gz)**。官方发布以对应标签为准。自行构建并分发修改版的发布者应提供实际使用的对应源码及获取方式，不能只指向上游最新版。

## English

The project applies the notice in Exhibit A of the [Mozilla Public License 2.0](./LICENSE) to the original desktop client source that its maintainers have authority to license. This includes application code in `src/`, `native/`, `scripts/` and `tests/`, build configuration, installer scripts and workflows, subject to the exceptions above. This notice applies starting with versions that contain it.

**The original contributions by the external authors in the four PRs listed above are excluded from this grant pending permission**, including portions retained in mixed or renamed files. This preserves any rights already granted separately. The repository and package license identifiers describe the covered code. Before redistributing a complete build, verify permissions for excluded material or omit it.

Commercial use is permitted. When distributing covered files or executables, preserve applicable notices and tell recipients where to obtain the corresponding covered source under the MPL. This includes changes to covered files and new files containing covered code. Independently written files containing no covered code may use different terms.

For an official build, match the app version to the exact `v<version>` tag on [GitHub Releases](https://github.com/valkia/aramgg_client/releases) and download its **Source code** archive. Distributors of modified builds must supply their own corresponding covered source. See [third-party notices](./THIRD_PARTY_NOTICES.md), [branding](./TRADEMARK.md) and [hosted services](./API_TERMS.md) for separate rights.
