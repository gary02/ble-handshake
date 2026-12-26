import type { LayerId, LayerInfo, ScenarioMeta } from '../types';

export const LTK_SHORT = '0x8A9F…D3E1';
export const IRK_SHORT = '0x3C12…9A7F';
export const LTK_FULL = '0x8A9F 42C7 6B10 E5D3 90A4 7F2E 11C8 D3E1';
export const IRK_FULL = '0x3C12 8F4B 0D6A 9E21 7B5C 1A88 4F0D 9A7F';
export const RPA_ADDRESS = '5E:A1:7C:2D:9B:04';
export const NUMERIC_CODE = '482910';
export const PASSKEY_CODE = '730415';

export const SCENARIOS: ScenarioMeta[] = [
  {
    id: 'connection',
    index: '01',
    title: '基础连接与明文通信',
    subtitle: '广播 · CONNECT_IND · 明文 ATT',
    precondition: 'Peripheral 尚未连接，NVS 密钥库为空。',
  },
  {
    id: 'pairing',
    index: '02',
    title: 'LESC 配对与绑定',
    subtitle: 'ATT 拦截 · ECDH · 数字比对 · NVS',
    precondition: '链路已连接但仍是明文，尚未绑定。',
  },
  {
    id: 'reconnect',
    index: '03',
    title: '绑定后自动回连',
    subtitle: 'IRK 解析 RPA · 跳过 SMP · 直接加密',
    precondition: '两端 NVS 均保存 LTK / IRK，当前处于断开状态。',
  },
  {
    id: 'mismatch',
    index: '04',
    title: '单端清除绑定故障',
    subtitle: '密钥不匹配 · 0x06 · 双端清空',
    precondition: '两端已绑定，模拟手机端点击“忽略此设备”。',
  },
];

export const AUTH_OPTIONS: { value: 'numeric' | 'passkey' | 'justworks'; label: string; hint: string }[] = [
  { value: 'numeric', label: 'Numeric Comparison', hint: '双端比对 6 位数字' },
  { value: 'passkey', label: 'Passkey Entry', hint: '外设显示，中心输入' },
  { value: 'justworks', label: 'Just Works', hint: '无交互，无 MITM 防护' },
];

export const LAYER_INFO: Record<LayerId, LayerInfo> = {
  gap: {
    id: 'gap',
    name: 'GAP · 通用访问规范',
    shortName: 'GAP',
    role: '高层 · 广播 / 连接 / 安全策略',
    summary:
      'GAP 位于高层，与 GATT 并列并直接面向应用层。它直接调用底层 HCI / Link Layer 控制广播、扫描与连接，同时调用 SMP 管理配对与安全等级。',
    duties: [
      '广播 ADV_IND 与扫描，发送 CONNECT_IND 建立链路',
      '调用 HCI / Link Layer 控制连接与链路行为',
      '维护 Security Mode & Level，并调用 SMP 启动配对',
      '借助 GATT 的 Generic Access Service 0x1800 存取 Device Name / Appearance',
    ],
    note: 'GAP 与 GATT 并列于高层；GAP 管“连接与安全策略”，GATT 管“服务与特征模型”。Mode 1 Level 1 为明文，LESC 未认证加密为 Level 2，MITM 认证加密为 Level 4。',
  },
  gatt: {
    id: 'gatt',
    name: 'GATT · 通用属性配置文件',
    shortName: 'GATT',
    role: '高层 · 服务与特征模型',
    summary:
      'GATT 位于 ATT 之上，与 GAP 并列并直接面向应用层。它把 ATT 传送的 Handle 字节流组织成有逻辑的 Service → Characteristic 模型。',
    duties: [
      '定义 Service、Characteristic 与 Descriptor 的层次结构',
      '把应用层业务映射为对 ATT 属性的读写',
      '管理特征值通知 / 指示等语义',
      '通过 Generic Access Service 0x1800 暴露 Device Name / Appearance',
    ],
    note: 'GATT 在 ATT 之上：ATT 只管按 Handle 读写字节流，GATT 负责把字节组织成应用能理解的服务与特征。',
  },
  smp: {
    id: 'smp',
    name: 'SMP · 安全管理协议（含 LESC）',
    shortName: 'SMP',
    role: '中层 · 配对、认证与密钥派生',
    summary:
      'SMP 与 ATT 完全并列，直接挂载在 L2CAP 之上并占用固定逻辑通道 CID 0x0006。它由 GAP 调用启动 LESC：用 P-256 ECDH 协商 DHKey，再认证并派生 LTK。',
    duties: [
      '经 L2CAP 固定通道 CID 0x0006 交换 SMP PDU',
      '交换 Pairing Request / Response 协商能力',
      '各自生成 P-256 密钥对，在空中只交换公钥',
      '本地计算 DHKey 并派生 LTK；用 Numeric Comparison / Passkey / Just Works 认证',
    ],
    note: 'SMP 与 ATT 是平级兄弟，分别走 L2CAP CID 0x0006 与 0x0004。LTK 在两端本地派生，绝不通过空口传输。',
  },
  att: {
    id: 'att',
    name: 'ATT · 属性协议',
    shortName: 'ATT',
    role: '中层 · 属性读写与安全守门员',
    summary:
      'ATT 与 SMP 完全并列，直接挂载在 L2CAP 之上并占用固定逻辑通道 CID 0x0004。它只负责按 Handle 读写字节流，同时检查属性权限，是安全守门员。',
    duties: [
      '经 L2CAP 固定通道 CID 0x0004 收发 ATT PDU',
      '处理 Read / Write Request 与 Response，按 Handle 读写字节流',
      '检查属性权限（加密 / 认证）',
      '权限不足返回 0x05 Insufficient Authentication',
    ],
    note: 'ATT 在 GATT 之下、L2CAP 之上；ATT 报错不是流程失败，而是 GAP 唤醒 SMP 启动 LESC 的导火索。',
  },
  l2cap: {
    id: 'l2cap',
    name: 'L2CAP · 逻辑链路控制与适配',
    shortName: 'L2CAP',
    role: '底层 · 逻辑通道复用',
    summary:
      'L2CAP 位于 ATT 与 SMP 之下，为上层协议提供逻辑通道复用、分段与重组。ATT 与 SMP 通过不同的固定 CID 并行挂载在它上面。',
    duties: [
      '为上层提供逻辑链路与多路复用',
      'ATT 使用固定通道 CID 0x0004',
      'SMP 使用固定通道 CID 0x0006',
      '完成上层 PDU 的分段、重组与流量适配',
    ],
    note: 'ATT 与 SMP 都直接跑在 L2CAP 之上：CID 0x0004 承载属性读写，CID 0x0006 承载安全配对。',
  },
  nvs: {
    id: 'nvs',
    name: 'NVS · 密钥库',
    shortName: 'NVS',
    role: '底层 · 绑定信息持久化',
    summary:
      '非易失性密钥存储，位于协议栈底座。绑定成功后保存 LTK 与 IRK，断电不丢失，让后续回连可以跳过 SMP 配对。',
    duties: ['持久化保存 LTK（链路加密）', '持久化保存 IRK（解析对端 RPA）', '断线重连时直接供 GAP 取用'],
    note: '绑定是双端契约：任一端的 LTK / IRK 丢失都可能导致 PIN or Key Missing (0x06)。',
  },
};
