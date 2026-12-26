# AirTrace · BLE 协议与安全流程交互演示器

面向开发者与学习者的单页 BLE 协议可视化应用：左右对称展示 Central / Peripheral 双端协议栈（Application → GAP | GATT → SMP | ATT → L2CAP → NVS 密钥库），用状态机驱动的数据包动画与 HCI / Sniffer 抓包日志还原连接、配对、绑定与自动回连的完整生命周期。

## 启动

```bash
npm install
npm run dev      # 本地开发，默认 http://localhost:5173
npm run build    # 生产构建
npm run preview  # 预览构建产物
```

## 四个核心场景

| 场景 | 关键流程 | 状态变化 |
| --- | --- | --- |
| 01 基础连接与明文通信 | ADV_IND 广播 → CONNECT_IND → 明文 ATT 读取电量特征 | Connected=true, Encrypted=false, Bonded=false |
| 02 LESC 配对与绑定 | 受保护读取 → ATT 返回 0x05 → GAP 唤醒 SMP → 能力交换（SC=1, Bond=1）→ P-256 ECDH 公钥交换（LTK 仅本地派生）→ Numeric Comparison / Passkey / Just Works → 加密并写入 NVS → 重发读取成功 | 加密升级至 Mode 1 Level 4（Just Works 为 Level 2），Bonded=true，两端 NVS 保存 LTK / IRK |
| 03 绑定后自动回连 | Peripheral 使用 IRK 生成 RPA 广播 → Central 用 NVS 中的 IRK 后台解析身份 → 自动 CONNECT_IND → 从 NVS 取出 LTK 直接加密（跳过 SMP）→ ATT 读写恢复 | Connected=true, Encrypted=true, 无配对弹窗 |
| 04 单端清除绑定故障 | Central “忽略设备”清空 LTK / IRK，Peripheral 保留旧绑定 → 重新连接 → Peripheral 请求加密，Central 无 LTK 返回 PIN or Key Missing (0x06) 并断链 → 双端同步清除建议与一键修复演示 | Connected=false, Encrypted=false, 绑定不一致 |

## 交互说明

- 顶部控制栏：4 个场景切换、上一步 / 下一步 / 自动播放暂停 / 重置、LESC 认证方式下拉框（Numeric Comparison / Passkey / Just Works）。
- 播放自动在需要用户确认的认证步骤暂停；完成后继续，并在最后一步自动停止。
- Numeric Comparison 弹出双端 6 位数字比对卡片（`482910`），必须点击“确认匹配”才能继续；Passkey Entry 由用户在 Central 输入外设屏幕显示的 6 位数字（`730415`）。
- 协议栈严格按官方架构分层：顶层并列 GAP / GATT（直接面向 Application，GATT 位于 ATT 之上），中层并列 SMP / ATT（分别通过 L2CAP 固定通道 CID 0x0006 / 0x0004），底层为 L2CAP 与 NVS 密钥库。
- 点击左右协议栈任意协议层（GAP / GATT / SMP / ATT / L2CAP / NVS）可切换下方“协议层职责”说明卡片，并高亮对应层。
- 底部“步骤解说”随步骤更新原理说明、协议要点与关键事实；右侧实时日志与动画事件按时间顺序联动。
- 支持桌面、平板与手机宽度；窄屏下空中信道折叠为中央 RF 轨道，双端协议栈仍保持左右对称。

## 源码结构

```
src/
  App.tsx                 状态机编排、播放控制、日志揭示、弹窗流程
  components/
    Stage.tsx             双端协议栈、空中信道、SVG 轨迹与数据包胶囊动画
    Inspector.tsx         步骤解说、协议层职责卡片、抓包日志流
    AuthModal.tsx         Numeric Comparison / Passkey Entry 认证弹窗
  data/
    scenarios.ts          四个场景的步骤、状态、数据包与日志定义
    constants.ts          场景元数据、协议层职责、密钥与认证常量
  types.ts                BleState / Step / Packet / LogEntry 等类型
  styles.css              设计令牌、响应式布局与动效
```
