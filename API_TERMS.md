# ARAMGG 数据 API 与托管服务条款 / Hosted API terms

本页说明客户端源码授权与线上服务的关系。使用 ARAMGG 托管服务时，适用[官网服务条款及 Data API 补充条款](https://aramgg.com/zh-CN/terms-of-service)、所选方案和结账时展示的交易条件。本页不另设价格、退款政策或许可费。

## 接入和使用

1. [MPL-2.0](./LICENSING.md) 授予受覆盖源码的使用、修改与分发权。下载源码不附带服务器访问凭据、付费额度、官方发布权限、服务端代码或数据再授权。可自行实现或接入其他服务。
2. [接口文档](https://data.dtodo.cn/api/v1/zh-CN/docs/cf-data-api.md)区分公开配置、公共只读 MCP 和需要个人 Key 的接口。使用受保护端点时，请在[开发者后台](https://data.dtodo.cn/developer.html?locale=zh-CN)取得自己的凭据，按相应额度、速率限制和已承诺的署名要求调用。请勿在仓库、安装包、日志或公开工单中放入个人 Key。
3. [API 平台](https://aramgg.com/zh-CN/api)列出方案与服务范围。收费服务涉及数据聚合、多语言整理、托管查询与分析等。接入 API 不转让上游游戏素材、原始数据或第三方商标的权利。再发布数据时，须另行核对数据来源和适用授权。
4. 可选实时分析和官方客户端的战绩上传是两条独立的数据流。前者使用个人 Key，后者不以填写 Key 为前提。请分别查看[实时分析字段](https://github.com/valkia/aramgg_client/blob/master/docs/LIVE_MATCH_ADVISOR.md)、[战绩上传说明](https://github.com/valkia/aramgg_client/blob/master/docs/MATCH_HISTORY_UPLOAD_API.md)和[网站隐私政策](https://aramgg.com/zh-CN/privacy-policy)。

这些服务条件不改变 MPL 赋予的源码权利。仅在本地修改或分发受覆盖代码，不产生购买 ARAMGG 服务的义务。

## English

The [website terms and Data API addendum](https://aramgg.com/en/terms-of-service), selected plan and checkout terms govern hosted services. This page introduces no new fees or refund policy. The [client license](./LICENSING.md) does not include credentials, paid credits, access to the backend source, rights to publish official builds, or a sublicense to third-party data or assets.

Use the [API documentation](https://data.dtodo.cn/api/v1/en/docs/cf-data-api.md) to distinguish public endpoints from authenticated requests. Use your own credentials and follow the limits and attribution commitments of your [plan](https://aramgg.com/en/api). Keep keys out of builds, source, logs and public reports. Live analysis uses a personal key. Official match-history uploads operate separately. See the data-flow documents above and the [website privacy policy](https://aramgg.com/en/privacy-policy).

The hosted service terms do not restrict MPL rights. You may use another backend. Modifying or distributing covered code does not require buying an ARAMGG subscription.
