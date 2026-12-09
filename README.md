# 云哨 · 无人机实时位置网页使用说明

飞手可以在浏览器中选择本机、查看附近飞机、核对位置时效和水平距离。联调人员可以从本地接口送入定位报文，并在页面查看每条报文的处理结果。

## 在 Windows 上启动

1. 安装带有 npm 的 Node.js 22 或更高版本。可用 Windows 终端执行 `winget install --id OpenJS.NodeJS.LTS -e`，也可使用 [Node.js 官方安装包](https://nodejs.org/zh-cn/download)。安装后重新打开终端。
2. 打开本项目的 `airspace` 文件夹，在资源管理器地址栏输入 `powershell` 并回车。在这个终端执行：

   ```powershell
   node --version
   node server.js
   ```

3. 打开 [监视工作台](http://127.0.0.1:8765/)。保持终端运行，结束使用时按 Ctrl+C。macOS、Linux 的启动命令相同。也可用 `npm start` 启动。
4. 点击 **开始回放**。启动回放的会话默认以 DEMO-A 为本机。顶部提供 [网页使用说明](http://127.0.0.1:8765/guide.html)。

**运行依赖**只有 Node.js 标准库和支持 ES 模块、Canvas、原生 dialog、AbortSignal.timeout 的现代浏览器。运行主程序和接口测试均无需 npm install、数据库、地图密钥或外网。源码、数据、底图均在本目录中。端口被占用时，可先在 PowerShell 设置 `$env:AIRSPACE_PORT="8877"`，启动后访问对应端口。

## 约 20 秒完成双机演示

| 时点 | 操作与预期画面 |
| --- | --- |
| 初次打开 | 数据源为「本地接口测试」，等待首条报文。地图有太仓区域底图，当前有效飞机为 0。 |
| 0 秒 | 点击「开始回放」。地图和列表各有 A、B 两架，A 在东经 121.1000000°、北纬 31.5000000°，相对起飞地 30.0 m。初始间距约 284 m。 |
| 2 秒 | 两机间距约 76 m。「接近提醒」显示双方编号和水平距离，本机 100 m 半径以虚线圈表示。 |
| 4 秒 | 距离恢复到约 275 m，当前提醒解除，显示解除原因。 |
| 5–7 秒 | 展开「接口调试」，核对 B 的迟到、A 的未知坐标和 B 的重复报文。点位一直保持在各自最近有效位置。点开记录可查看接收时间、定位字段和结果码。 |
| 17、19 秒 | A、B 依次过期。两点保留并灰显，有效数最终降为 0。第 7 秒发完报文后，演示时钟继续走。 |
| 重播或退出 | 「重新回放」从第 0 秒重启。「本地接口」结束回放并等待真实 HTTP 请求。切换前的弹窗可以取消。确认后所有浏览器同步清空本轮航迹与记录。 |

**地图与列表。** 点击飞机卡片右侧的定位按钮，地图会居中到该机。点击地图标记会展开对应卡片。在地图上拖动可平移，点加减号缩放，点四角按钮查看全部飞机。键盘聚焦地图后，方向键平移，加减键缩放。飞机卡片同时显示经纬度、定位时间、多久未更新、高度及基准和可计算的水平距离。展开卡片可看完整日期、后台接收时间、机型、来源、接收点和绑定状态。

**两名飞手。** 用两个独立浏览器会话打开同一服务，各自在「本会话本机」选择 A 或 B。选择写入 sessionStorage，刷新同一标签页会保留，重新开一轮输入时会重新核对。纯观察者可留空。明确标为 unbound 的飞机供观察、不能选为本机；unknown 可由操作者手动选择，绑定状态仍显示未知。窄屏上航空器列表在地图下方。

**提醒和时间。** 只对本机与其他位置仍有效的飞机计算 WGS-84 球面水平距离。小于 100 m 进入，达到 100 m 解除。判断使用未舍入的值，提醒显示到 0.1 m。多个附近目标按距离排序。提醒因分离、过期或本机切换而解除时显示原因。定位年龄达到 15 秒为过期，高度缺失或基准不明时仍可观察水平接近。演示阈值由开发说明指定，正式运行阈值待现场确认。浏览器断连时保留最后同步画面并单独提示，恢复后按服务端当前状态更新。

**识别两种钟。** 顶栏在回放时显示演示时钟，本地接口模式显示后台时钟，均按北京时间展示。「最近收包时间」始终是后台真实收包时间。过期判断按服务端当前业务时钟减去有效定位时间计算。每个会话约每 0.4 秒刷新一次，显示时点会有一次轮询量级的差异。

## 在本地送入两条报文

1. 在页面切换至「本地接口」，确认清空上一轮数据。
2. 保持服务运行，在同一项目目录另开终端，执行 `node examples/send.js` 或 `npm run send`。
3. 发送脚本自动填入当时的北京时间，间隔约 2 秒提交两次。两次响应均应为 HTTP 200、accepted。网页显示 LOCAL-01 的经度从 121.1000000°E 变为 121.1012000°E，仍为同一个点。
4. 展开「接口调试」可查看两条实际接收记录。请求脚本支持 `AIRSPACE_URL` 覆盖服务地址，局域网认证使用 `AIRSPACE_PASSWORD`。

如需手工接入，可在 Windows PowerShell 直接粘贴以下示例。第一条有效，第二条验证未知坐标处理。

```powershell
$baseUrl = "http://127.0.0.1:8765"
$observation = @{
  upicMsn = "TEST-01"
  timeStamp = [DateTime]::UtcNow.AddHours(8).ToString("yyyyMMddHHmmss")
  uavLonLat = "1211000000|315000000"
  coordinate = 1
  height = 300
  source = "local-test"
  bindingStatus = "bound"
}
Invoke-RestMethod -Method Post -Uri "$baseUrl/api/positions" -ContentType "application/json" -Body ($observation | ConvertTo-Json)
$observation.uavLonLat = "-10000000|-10000000"
Invoke-RestMethod -Method Post -Uri "$baseUrl/api/positions" -ContentType "application/json" -Body ($observation | ConvertTo-Json)
Invoke-RestMethod -Uri "$baseUrl/api/aircraft" | ConvertTo-Json -Depth 6
```

## 接口契约

### POST /api/positions

接收单条 UTF-8 JSON 对象，上限 16 KiB。回放与本地写入互斥。直接重用回放文件的 payload 时，旧定位时间会使该机立刻显示过期；联调请填入当时的定位时间。

| 字段 | 类型与约定 |
| --- | --- |
| upicMsn | 必填字符串。当前一期按该标识维护一架飞机，displayId 同值。uasModel 只显示。 |
| timeStamp | 必填字符串，14 位北京时间 yyyyMMddHHmmss。拒绝非法日期、未知值 19691231235959、超出未来偏差的时间。AIRSPACE_FUTURE_MS 默认 2000 毫秒，重启生效。 |
| uavLonLat | 必填字符串，经度整数和纬度整数以竖线分隔，各除以 10⁷ 后为度。先识别整对未知值，再检查 ±180°、±90° 范围。绝不以遥控站位置补无人机位置。 |
| coordinate | 必填整数，1 表示 WGS-84。2（CGCS2000）及其他未适配值暂缓绘点并返回原因。 |
| height / heightDatum | height 为可选整数，单位 0.1 m，缺失或 -999999 表示未知。表 71 的 height 默认基于起飞地；设备若基准不明，显式传空字符串或 unknown。 |
| source / receiverId | 可选短文本。source 缺省由当前输入通道补齐，receiverId 记录接收点。两站上报同一条有效位置只保留一个点。 |
| flightId / orderId | 可选飞行标识，优先取 flightId。显示最新观测的飞行编号，同刻不同飞行标识判冲突。 |
| bindingStatus / uasModel | 可选。绑定状态为 bound、unbound 或 unknown，默认 unknown。机型为可选文本。 |

正常请求和业务拒绝均返回 result、code、reason、receivedAt。receivedAt 为服务端生成的 ISO UTC 时间。任何输入中的额外字段都不进入输出或调试记录。状态与记录保存在内存，重启即清空。

| HTTP | result 或错误 | 含义 |
| --- | --- | --- |
| 200 | accepted | 更新该飞机的最近有效位置。 |
| 200 | duplicate / late | 同刻关键字段相同 / 定位比最新位置早；保留已有位置及其寿命。 |
| 200 | conflict | 同刻经纬度、高度、高度基准或飞行标识冲突，保留原记录。 |
| 200 | invalid | 缺字段、非法日期、未知或超范围坐标、暂未支持的基准等。code 可细分 time_unknown、future、coordinate_unknown 等。 |
| 422 | invalid 或 error | 位置字段类型不符，或切换参数不合约定。 |
| 400 / 413 / 415 | error | JSON 语法错误 / 超过 16 KiB / 未使用 application/json。 |
| 401 / 403 / 409 | error | 未通过配置的身份验证 / 来源被拒 / 回放期间写入或轮次冲突。 |
| 404 / 500 | error | 入口不存在 / 服务处理失败。 |

示例响应如下，实际时间取自后台。

```json
{"result":"accepted","code":"accepted","reason":"已更新有效位置","receivedAt":"2026-12-09T02:00:00.123Z"}
```

```json
{"result":"invalid","code":"coordinate_unknown","reason":"无人机坐标为未知值","receivedAt":"2026-12-09T02:00:01.123Z"}
```

### GET /api/aircraft

返回 mode、generation（数据轮次）、clock（业务时钟）、lastReceivedAt、validCount、total（本轮已处理报文数）、aircraft、logs 和 replay。aircraft 保留过期的最后有效位置。每架含 aircraftId、displayId、flightId、source、receiverId、positionTime、receivedAt、ageMs、delayMs、coordinate、lon、lat、height（米）、heightDatum、bindingStatus、uasModel、dataStatus（valid 或 stale）。delayMs 对真实请求使用收包时钟，对回放使用演示时钟。最近 60 条处理记录按收包倒序，单条结果与飞机的位置有效性分别记录。非法 JSON 等协议层错误由 HTTP 直接返回。

### POST /api/mode

发送 `{"mode":"replay"}` 从头播放，或 `{"mode":"local"}` 清空回放并接收本地输入。可附带最近快照的 generation 防止覆盖另一个操作者已切换的轮次。响应与 GET 快照同形。此操作影响连接到该服务的所有浏览器。

## 用手机连接同一服务

默认监听 127.0.0.1，仅供本机使用。让电脑与手机连接同一个可信测试局域网。停止现有服务，在 PowerShell 中执行：

```powershell
$env:AIRSPACE_HOST = "0.0.0.0"
$env:AIRSPACE_PASSWORD = Read-Host "输入本次演示口令"
node server.js
```

运行 `ipconfig` 查电脑的局域网 IPv4，例如 192.168.1.25。手机打开 `http://192.168.1.25:8765/`，浏览器提示时输入用户名 `monitor` 和本次口令。按实际 IP 替换示例地址。Windows 防火墙如有提示，仅允许所需的专用网络。工作台与 API 使用相同的 HTTP Basic 身份验证，浏览器从同源取数；跨域网页写入会被拒绝。HTTP 本身不加密，跨不可信网络需另配 HTTPS 和独立访问控制。回到本机模式时，关闭该终端并重新按默认方式启动。

## 源码、数据和地图

| 位置 | 用途 |
| --- | --- |
| server.js、state.js | HTTP 服务、输入模式、统一解析、时效和有界处理记录。 |
| web/ | 工作台、网页说明、地图渲染、会话级本机选择及水平距离计算。 |
| data/replay.json | 按开发说明验收时点重建的 8 条合成事件。offsetSec 从点击回放起算，同秒事件按数组顺序输入。 |
| examples/send.js | 可独立运行的本地请求示例。 |
| tests/、docs/ | 可执行测试、验收记录、双机接近与位置过期截图。 |

地图使用本地 WGS-84 矢量数据，采用以视图中心纬度缩放的等距圆柱投影。距离用原始 WGS-84 经纬度和 Haversine 球面公式计算。太仓离线底图范围为东经 121.077–121.123°、北纬 31.486–31.514°；超出范围提示底图覆盖情况，列表、标记、提醒仍可使用。地图地物与模拟航迹是独立图层。本图供原型态势展示。

web/area.json 取自 OpenStreetMap 地图 API，保留研究区域的道路、水系、地块、建筑与地名。地图数据 © OpenStreetMap 贡献者，按 ODbL 1.0 提供。[数据贡献与许可](https://www.openstreetmap.org/copyright) · [本次区域数据入口](https://api.openstreetmap.org/api/0.6/map?bbox=121.077,31.486,121.123,31.514)

## 第三方设备和基地接入

1. 向提供方取得真实样例、传输方向、授权访问条件、飞机标识、字段单位、时区、高度与水平坐标基准，记录接收点及刷新率。设备输出十进制度时，适配层应乘以 10⁷ 后填入本接口，避免重复缩放。
2. 在接收器或基地转发程序中把报文映射为上述 JSON，再调用本地入口。后台的统一解析在 state.js 的 parsePosition。收到二进制 RID 包时，先按设备协议解码；收到 CGCS2000 时，需要经核实的基准转换参数。
3. 联调时保留真实请求、接收时间和画面，与独立已知位置核对。验证通过后才能增加对应的真实来源标识。当前本地脚本只验证了 HTTP 接入。
4. 本地随附手册是 GB 46750—2025《民用无人驾驶航空器系统运行识别规范》。字段缩放对照开发说明及 MH/T 4066—2026 表 71。该行业标准第 10.14 节描述 USS 订阅 UOM 网络式识别数据，第 10.15 节描述 USS 通过 HTTPS POST 报送广播式识别，报送频率至少每秒一次。正式报文、身份认证、授权队列及现场验证仍需由团队与提供方落实。[中国民航局标准原文](https://www.caac.gov.cn/XXGK/XXGK/BZGF/HYBZ/202610/t20261015_231865.html)
5. 逸凡方案中的语音协调、空域时分调度、三维冲突预测、避让建议与处置闭环属于后续建设。本轮交付覆盖 AI 开发说明的一期位置网页功能。

## 复验

在项目目录运行 `npm test`。PowerShell 若限制 npm.ps1，可用 `npm.cmd test`。浏览器复验、运行环境、截图和仍待现场验证的项目见 [验收记录](docs/验收记录.md)。
