import type {
  AuthMethod,
  BleState,
  KeyStore,
  LogEntry,
  LogTone,
  Packet,
  ProtocolTag,
  ScenarioId,
  Side,
  Step,
} from '../types';
import {
  IRK_SHORT,
  LTK_SHORT,
  NUMERIC_CODE,
  PASSKEY_CODE,
  RPA_ADDRESS,
} from './constants';

const emptyKeys = (): KeyStore => ({ ltk: null, irk: null });
const bondedKeys = (): KeyStore => ({ ltk: LTK_SHORT, irk: IRK_SHORT });

function makeState(overrides: Partial<BleState> = {}): BleState {
  return {
    connected: false,
    encrypted: false,
    bonded: false,
    securityLevel: 1,
    authenticated: false,
    scanning: false,
    advertising: false,
    rpa: null,
    rpaResolved: false,
    attDenied: false,
    derived: false,
    mismatch: false,
    peripheralStaleBond: false,
    readSuccess: false,
    pendingRead: false,
    lastRead: null,
    ...overrides,
    centralKeys: overrides.centralKeys
      ? { ...overrides.centralKeys }
      : emptyKeys(),
    peripheralKeys: overrides.peripheralKeys
      ? { ...overrides.peripheralKeys }
      : emptyKeys(),
  };
}

function nextState(prev: BleState, patch: Partial<BleState>): BleState {
  return {
    ...prev,
    ...patch,
    centralKeys: patch.centralKeys ? { ...patch.centralKeys } : { ...prev.centralKeys },
    peripheralKeys: patch.peripheralKeys ? { ...patch.peripheralKeys } : { ...prev.peripheralKeys },
  };
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function formatTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const seconds = Math.floor(safe / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${pad(minutes)}:${pad(seconds % 60)}.${pad(safe % 1000, 3)}`;
}

interface LogSeed {
  at: number;
  tag: ProtocolTag;
  text: string;
  tone?: LogTone;
  side?: Side | 'both';
}

type PacketSeed = Omit<Packet, 'id'>;

interface StepSeed {
  title: string;
  summary: string;
  detail: string[];
  insight?: { title: string; text: string };
  facts?: string[];
  focusLayers: Step['focusLayers'];
  state: BleState;
  packets?: PacketSeed[];
  logs?: LogSeed[];
  confirmLogs?: LogSeed[];
  requiresConfirm?: Step['requiresConfirm'];
  airNote?: string;
  duration: number;
  repairLog?: LogSeed;
}

const CHANNELS = 'ch 37 / 38 / 39';

function authConfig(method: AuthMethod) {
  if (method === 'numeric') {
    return {
      display: 'Numeric Comparison',
      authReq: 'SC=1, Bond=1, MITM=1',
      ioCentral: 'DisplayYesNo',
      ioPeripheral: 'DisplayYesNo',
      keyDist: 'EncKey | IdKey',
    };
  }
  if (method === 'passkey') {
    return {
      display: 'Passkey Entry',
      authReq: 'SC=1, Bond=1, MITM=1',
      ioCentral: 'KeyboardOnly',
      ioPeripheral: 'DisplayOnly',
      keyDist: 'EncKey | IdKey',
    };
  }
  return {
    display: 'Just Works',
    authReq: 'SC=1, Bond=1, MITM=0',
    ioCentral: 'NoInputNoOutput',
    ioPeripheral: 'NoInputNoOutput',
    keyDist: 'EncKey | IdKey',
  };
}

function buildSteps(scenarioId: ScenarioId, authMethod: AuthMethod): Step[] {
  const steps: Step[] = [];
  const variant = scenarioId === 'pairing' ? authMethod : 'base';
  let stepIndex = 0;
  let clock = 0;

  const add = (seed: StepSeed): Step => {
    const id = `${scenarioId}-${variant}-${stepIndex}`;
    const baseClock = clock;

    const makeLog = (log: LogSeed, index: number, prefix = 'log'): LogEntry => ({
      id: `${id}-${prefix}-${index}`,
      at: log.at,
      timestamp: formatTimestamp(baseClock + log.at),
      tag: log.tag,
      text: log.text,
      tone: log.tone,
      side: log.side,
    });

    const packets: Packet[] = (seed.packets ?? []).map((packet, index) => ({
      ...packet,
      id: `${id}-pkt-${index}`,
    }));
    const logs = (seed.logs ?? []).map((log, index) => makeLog(log, index));
    const confirmLogs = (seed.confirmLogs ?? []).map((log, index) =>
      makeLog(log, index, 'confirm'),
    );
    const repairLog = seed.repairLog ? makeLog(seed.repairLog, 0, 'repair') : undefined;

    const lastPacketEnd = packets.reduce(
      (max, packet) => Math.max(max, packet.startAt + packet.duration),
      0,
    );
    const lastLogAt = logs.reduce((max, log) => Math.max(max, log.at), 0);
    const duration = Math.max(seed.duration, lastPacketEnd + 650, lastLogAt + 550);

    const step: Step = {
      id,
      index: stepIndex,
      title: seed.title,
      summary: seed.summary,
      detail: seed.detail,
      insight: seed.insight,
      facts: seed.facts,
      focusLayers: seed.focusLayers,
      state: seed.state,
      packets,
      logs,
      confirmLogs,
      requiresConfirm: seed.requiresConfirm,
      airNote: seed.airNote,
      duration,
      repairLog,
    };

    clock += duration + 280;
    stepIndex += 1;
    steps.push(step);
    return step;
  };

  if (scenarioId === 'connection') {
    const initial = makeState({ scanning: true });

    const step1State = nextState(initial, {
      advertising: true,
      scanning: true,
    });
    add({
      title: 'Peripheral 广播',
      summary: '外设通过 GAP 在三个广播信道发送 ADV_IND，告诉附近的中心设备“我在这里”。',
      detail: [
        '锁端还没有被任何中心设备发现，因此周期性发送广播。广播只携带设备名、服务 UUID 等少量信息，用来让扫描者发现它。',
        '此时还没有连接，更没有加密或绑定；ATT / SMP 都尚未参与。',
      ],
      insight: {
        title: 'GAP 负责“被看见”',
        text: '广播与扫描属于 GAP。ADV_IND 是可连接、可扫描的传统广播包，Central 在扫描窗口内收到它。',
      },
      facts: ['ADV_IND', CHANNELS, 'RSSI -48 dBm'],
      focusLayers: ['gap'],
      state: step1State,
      packets: [
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'ADV_IND · 广播',
          protocol: 'GAP',
          broadcast: true,
          startAt: 0,
          duration: 1150,
          detail: 'ADV_IND 携带 Flags 与 Lock Service UUID；Central 在扫描窗口内收到广播。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'GAP',
          text: `Peripheral 在 ${CHANNELS} 信道发送 ADV_IND（Lock_01）`,
          tone: 'info',
        },
        {
          at: 900,
          tag: 'GAP',
          text: 'Central 扫描到广播 · RSSI -48 dBm · 可连接',
          tone: 'info',
        },
      ],
      duration: 1900,
    });

    const step2State = nextState(step1State, {
      advertising: false,
      scanning: false,
      connected: true,
      encrypted: false,
      bonded: false,
      securityLevel: 1,
    });
    add({
      title: 'CONNECT_IND 建立链路',
      summary: 'Central 发出 CONNECT_IND，双方从广播态进入物理连接，链路仍为明文。',
      detail: [
        '扫描到目标后，Central 通过 GAP 发送 CONNECT_IND，确定连接参数并建立链路。',
        '连接成功只代表“可以通信”，并不代表“通信安全”。当前安全模式仍是 Mode 1, Level 1。',
      ],
      insight: {
        title: 'Connected ≠ Encrypted',
        text: 'CONNECT_IND 建立的是物理链路。除非随后执行配对或加密，否则所有 ATT 数据都以明文传输。',
      },
      facts: ['CONNECT_IND', 'Connected = true', 'Encrypted = false'],
      focusLayers: ['gap'],
      state: step2State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'CONNECT_IND',
          protocol: 'GAP',
          startAt: 0,
          duration: 1000,
          detail: 'CONNECT_IND：确定接入地址与连接间隔，物理链路建立。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'GAP',
          text: 'Central → Peripheral: CONNECT_IND（interval 30 ms）',
          tone: 'info',
        },
        {
          at: 800,
          tag: 'GAP',
          text: '物理链路建立 · Security Mode 1, Level 1（明文）',
          tone: 'ok',
        },
      ],
      duration: 1900,
    });

    const step3State = nextState(step2State, {
      readSuccess: true,
      lastRead: '85%',
    });
    add({
      title: '明文读取无权限特征',
      summary: 'Central 通过 ATT 直接读取电量特征，属性没有认证要求，明文通信成功。',
      detail: [
        'Central 的应用层通过 GATT 定位电量 Characteristic（handle 0x0018），再交给 ATT 发送 Read Request 给外设。',
        '外设 ATT 检查属性权限：该特征只要求可读，不要求认证，于是直接返回电量值。',
      ],
      insight: {
        title: '何时不需要配对？',
        text: '公开、低敏感的数据可以不设安全要求。但只要 Characteristic 涉及敏感操作，就应要求加密或认证。',
      },
      facts: ['Read Request', 'handle 0x0018', 'ATT · CID 0x0004', 'Read Response · 85%'],
      focusLayers: ['att', 'gatt'],
      state: step3State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Read Request · 0x0018',
          protocol: 'ATT',
          startAt: 0,
          duration: 850,
          detail: 'ATT Read Request：读取 handle 0x0018（电量），该属性无认证要求。',
        },
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Read Response · 85%',
          protocol: 'ATT',
          startAt: 1000,
          duration: 850,
          detail: 'ATT Read Response：明文返回电量 85%，业务读取成功。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'ATT',
          text: 'Central → Peripheral: Read Request handle 0x0018（电量）',
          tone: 'info',
        },
        {
          at: 750,
          tag: 'ATT',
          text: '属性权限：Read（无加密 / 认证要求）',
          tone: 'info',
        },
        {
          at: 1750,
          tag: 'ATT',
          text: 'Read Response: 85% · 明文通信成功',
          tone: 'ok',
        },
      ],
      duration: 2400,
    });

    return steps;
  }

  if (scenarioId === 'pairing') {
    const cfg = authConfig(authMethod);
    const initial = makeState({
      connected: true,
      encrypted: false,
      bonded: false,
      securityLevel: 1,
      authenticated: false,
      centralKeys: emptyKeys(),
      peripheralKeys: emptyKeys(),
    });

    add({
      title: '读取受保护特征值',
      summary: '在明文链路上，Central 尝试读取需要安全保护的门锁状态特征。',
      detail: [
        '连接本身不等于安全。Central 的应用层通过 GATT 定位受保护的门锁状态 Characteristic（handle 0x0024），ATT 将它封装为 Read Request 发往外设。',
        '外设的 ATT 不会把数据直接交出去，而是先检查该属性要求的权限。',
      ],
      insight: {
        title: 'ATT 是安全守门员',
        text: '每个特征值都有权限要求（Read、Write、Encrypt、Authentication 等）。权限不足时由 ATT 返回错误，而不是静默失败。',
      },
      facts: ['handle 0x0024', 'Read + Encryption', 'ATT · CID 0x0004', 'Security Level 1'],
      focusLayers: ['att', 'gatt'],
      state: nextState(initial, { pendingRead: true }),
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Read Request · 0x0024',
          protocol: 'ATT',
          startAt: 0,
          duration: 900,
          detail:
            'ATT Read Request：读取 handle 0x0024（门锁状态）。该属性要求安全连接，但当前链路是明文。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'ATT',
          text: 'Central → Peripheral: Read Request handle 0x0024（门锁状态）',
          tone: 'info',
        },
        {
          at: 700,
          tag: 'ATT',
          text: '属性权限：Read | Encryption Required',
          tone: 'info',
        },
      ],
      duration: 1800,
    });

    const step2State = nextState(initial, {
      attDenied: true,
      pendingRead: false,
    });
    add({
      title: 'ATT 拦截：Insufficient Authentication',
      summary: '外设 ATT 拒绝读取并返回 0x05；Central 的 GAP 安全策略随即唤醒 SMP。',
      detail: [
        '外设 ATT 发现当前链路不满足属性权限，直接返回错误码 0x05 Insufficient Authentication，没有泄露任何特征值。',
        'ATT 自己不会启动配对。错误上报后，Central 的 GAP 层根据安全策略判断“需要更高安全等级”，于是通知 SMP 启动 LESC 配对。',
      ],
      insight: {
        title: '为什么 ATT 报错会唤醒 SMP？',
        text: 'ATT 只负责拒绝并如实回报权限不足；是否升级链路安全由 GAP 的安全策略决定，具体配对握手则由 SMP 执行。',
      },
      facts: ['0x05 Insufficient Authentication', 'ATT → GAP', 'GAP → SMP'],
      focusLayers: ['att', 'gap', 'smp'],
      state: step2State,
      packets: [
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Error 0x05 · Insufficient Auth',
          protocol: 'ATT',
          error: true,
          startAt: 0,
          duration: 950,
          detail: 'ATT Error Response：Insufficient Authentication（0x05）。请求被拒绝，不返回特征值。',
        },
      ],
      logs: [
        {
          at: 750,
          tag: 'ATT',
          text: 'Peripheral → Central: Error Response · 0x05 Insufficient Authentication',
          tone: 'error',
        },
        {
          at: 1450,
          tag: 'GAP',
          text: '安全策略判定当前等级不足 → 通知 SMP 启动 LESC 配对',
          tone: 'warn',
        },
        {
          at: 1750,
          tag: 'SMP',
          text: 'LESC 配对流程准备就绪',
          tone: 'info',
        },
      ],
      airNote: 'ATT 拒绝请求 → GAP 触发 SMP 配对',
      duration: 2350,
    });

    add({
      title: 'SMP 能力交换',
      summary: `双方交换 Pairing Request / Response，协商开启 SC=1、Bonding=1 与 ${cfg.display}。`,
      detail: [
        'Central 的 SMP 发出 Pairing Request，声明自身 IO Capability、认证需求与密钥分发意图。',
        'Peripheral 返回 Pairing Response。双方确认使用 LE Secure Connections（SC=1）与绑定（Bonding=1），并选定认证方式。',
      ],
      insight: {
        title: '先谈能力，再算密钥',
        text: '能力交换阶段只协商参数，还没有任何密钥材料。SC=1 意味着后续使用 P-256 ECDH，而不是传统配对里明文交换 TK 的方式。',
      },
      facts: ['Pairing Request', 'Pairing Response', 'SMP · CID 0x0006', 'SC=1 · Bond=1', cfg.display],
      focusLayers: ['smp', 'l2cap'],
      state: initial,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'smp',
          toLayer: 'smp',
          label: 'Pairing Request · SC=1',
          protocol: 'SMP',
          startAt: 0,
          duration: 900,
          detail: `Pairing Request：AuthReq(${cfg.authReq})，IO Capability=${cfg.ioCentral}，KeyDist=${cfg.keyDist}。`,
        },
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'smp',
          toLayer: 'smp',
          label: 'Pairing Response · SC=1',
          protocol: 'SMP',
          startAt: 1050,
          duration: 900,
          detail: `Pairing Response：AuthReq(${cfg.authReq})，IO Capability=${cfg.ioPeripheral}，认证方式=${cfg.display}。`,
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'SMP',
          text: `Central → Peripheral: Pairing Request · AuthReq(${cfg.authReq}) · IO=${cfg.ioCentral}`,
          tone: 'info',
        },
        {
          at: 1000,
          tag: 'SMP',
          text: `Peripheral → Central: Pairing Response · IO=${cfg.ioPeripheral} · KeyDist=${cfg.keyDist}`,
          tone: 'info',
        },
        {
          at: 1950,
          tag: 'SMP',
          text:
            authMethod === 'justworks'
              ? '协商结果：LE Secure Connections + Bonding，认证方式 Just Works（MITM=0）'
              : `协商结果：LE Secure Connections + Bonding，认证方式 ${cfg.display}`,
          tone: authMethod === 'justworks' ? 'warn' : 'ok',
        },
      ],
      duration: 2950,
    });

    const step4State = nextState(initial, { derived: true });
    add({
      title: 'ECDH 公钥交换与 LTK 本地派生',
      summary: '双方只交换 P-256 公钥，各自在本地用 ECDH 算出相同 DHKey 并派生 LTK；空中没有 LTK。',
      detail: [
        'Central 与 Peripheral 各自生成一对 P-256 公私钥，私钥永远留在本地。空中只交换 64 字节公钥（X || Y）。',
        '收到对方公钥后，两端分别计算 DHKey = ECDH(本地私钥, 对端公钥)。由于 ECDH 的数学性质，双方得到相同的共享密钥。',
        '随后两端各自用 f5 派生 LTK。即使攻击者抓到了全部空中数据包，没有私钥也无法推出相同的 DHKey 与 LTK。',
      ],
      insight: {
        title: '为什么不怕被动窃听？',
        text: '空口上只有双方公钥。攻击者拿不到任何一端的私钥，也就无法计算 DHKey；LTK 从未离开设备，抗被动窃听。',
      },
      facts: ['P-256 ECDH', '仅交换公钥', 'LTK 空口传输 = 0 次'],
      focusLayers: ['smp'],
      state: step4State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'smp',
          toLayer: 'smp',
          label: 'Public Key · P-256 (64B)',
          protocol: 'SMP',
          key: true,
          startAt: 0,
          duration: 1000,
          detail: 'Central 公钥（64 字节 X || Y）进入空口；私钥不出设备。',
        },
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'smp',
          toLayer: 'smp',
          label: 'Public Key · P-256 (64B)',
          protocol: 'SMP',
          key: true,
          startAt: 1150,
          duration: 1000,
          detail: 'Peripheral 生成自身 P-256 密钥对，仅回传公钥。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'SMP',
          text: 'Central 本地生成 P-256 密钥对，仅公钥进入空口',
          tone: 'key',
        },
        {
          at: 950,
          tag: 'SMP',
          text: 'Peripheral 收到对端公钥，生成自身 P-256 密钥对并回传公钥',
          tone: 'key',
        },
        {
          at: 2000,
          tag: 'SMP',
          text: '双方本地计算 DHKey = ECDH(Priv, PeerPub) — 结果一致',
          tone: 'key',
        },
        {
          at: 2250,
          tag: 'SMP',
          text: `f5 派生 LTK = ${LTK_SHORT}（仅保存在本地 RAM；空口没有 LTK 包）`,
          tone: 'ok',
        },
      ],
      airNote: 'LTK 不经过空口 · 仅本地 ECDH 派生',
      duration: 3150,
    });

    let authDoneState: BleState;
    if (authMethod === 'justworks') {
      authDoneState = nextState(step4State, { authenticated: false });
      add({
        title: 'Just Works：跳过身份比对',
        summary: '双方不做数字比对，直接完成 LESC 配对；链路会加密，但没有防中间人能力。',
        detail: [
          '当两端 IO Capability 都是 NoInputNoOutput 时，只能选择 Just Works。',
          '它仍然使用 LESC 与 P-256 加密，但不验证对端身份，因此攻击者若实施中间人攻击无法被发现。',
        ],
        insight: {
          title: 'Just Works 的取舍',
          text: '无需屏幕或键盘，体验最好；但没有 MITM 防护。只应对低敏感数据或受控环境使用。',
        },
        facts: ['无弹窗', 'MITM = 0', 'Mode 1 · Level 2'],
        focusLayers: ['smp'],
        state: authDoneState,
        airNote: 'Just Works · 无 MITM 防护',
        logs: [
          {
            at: 0,
            tag: 'SMP',
            text: 'Just Works：跳过数字比对与用户交互',
            tone: 'warn',
          },
          {
            at: 650,
            tag: 'SMP',
            text: '确认值交换完成；未进行 MITM 认证（AuthReq MITM=0）',
            tone: 'warn',
          },
        ],
        duration: 1700,
      });
    } else if (authMethod === 'numeric') {
      authDoneState = nextState(step4State, { authenticated: false });
      add({
        title: '身份认证：Numeric Comparison',
        summary: '两端由公钥与随机数独立算出同一个 6 位数字，等待你点击确认匹配。',
        detail: [
          '双方各自计算 6 位比对码并在屏幕上显示：Central 手机与 Peripheral 门锁会看到相同的数字。',
          '用户只需确认两端数字是否一致。若存在中间人，两端看到的数字几乎必然不同，从而暴露攻击。',
        ],
        insight: {
          title: '为什么能防 MITM？',
          text: '比对码由 ECDH 公钥与随机数通过 g2 计算，并不通过空口传输。中间人无法同时让两端看到一致的数字。',
        },
        facts: ['g2 派生 6 位码', '用户点击确认', 'MITM 防护'],
        focusLayers: ['smp'],
        state: authDoneState,
        requiresConfirm: 'numeric',
        airNote: '比对码仅本地生成 · 不经过空口',
        logs: [
          {
            at: 0,
            tag: 'SMP',
            text: `使用 g2(PubC, PubP, Na, Nb) 生成 6 位比对码 ${NUMERIC_CODE}，等待用户确认`,
            tone: 'key',
          },
        ],
        confirmLogs: [
          {
            at: 1500,
            tag: 'SMP',
            text: '用户确认两端数字一致 → Numeric Comparison 认证通过',
            tone: 'ok',
          },
          {
            at: 1750,
            tag: 'SMP',
            text: 'f4 / f6 校验完成：MITM 防护生效',
            tone: 'ok',
          },
        ],
        duration: 1400,
      });
    } else {
      authDoneState = nextState(step4State, { authenticated: false });
      add({
        title: '身份认证：Passkey Entry',
        summary: 'Peripheral 屏幕显示 6 位 Passkey，Central 输入相同数字完成认证。',
        detail: [
          'Peripheral 拥有显示屏，生成并显示 6 位 Passkey；Central 拥有键盘，由用户输入看到的数字。',
          'Passkey 只在用户输入时参与认证计算，不会以明文形式在空口上传输。',
        ],
        insight: {
          title: '为什么能防 MITM？',
          text: '中间人不知道 Peripheral 屏幕上显示的 Passkey，无法向两端同时冒充。输入一致才说明两端对应同一密钥通道。',
        },
        facts: ['Peripheral 显示', 'Central 输入', 'MITM 防护'],
        focusLayers: ['smp'],
        state: authDoneState,
        requiresConfirm: 'passkey',
        airNote: 'Passkey 不出现在空口 · 由用户输入',
        logs: [
          {
            at: 0,
            tag: 'SMP',
            text: `Peripheral 显示 6 位 Passkey ${PASSKEY_CODE}，等待 Central 输入`,
            tone: 'key',
          },
        ],
        confirmLogs: [
          {
            at: 1500,
            tag: 'SMP',
            text: 'Central 输入 Passkey 一致 → Passkey Entry 认证通过',
            tone: 'ok',
          },
          {
            at: 1750,
            tag: 'SMP',
            text: 'f4 / f6 校验完成：MITM 防护生效',
            tone: 'ok',
          },
        ],
        duration: 1400,
      });
    }

    const level = authMethod === 'justworks' ? 2 : 4;
    const step6State = nextState(authDoneState, {
      encrypted: true,
      bonded: true,
      securityLevel: level,
      authenticated: authMethod !== 'justworks',
      centralKeys: bondedKeys(),
      peripheralKeys: bondedKeys(),
      derived: true,
      pendingRead: false,
    });
    add({
      title: '链路加密与 NVS 持久化绑定',
      summary: `使用本地 LTK 启动加密，链路升至 Mode 1, Level ${level}；Bonding=1 将 LTK 与 IRK 写入两端 NVS。`,
      detail: [
        '双方用已经派生的 LTK 派生会话密钥，启动 AES-CCM 128-bit 链路加密。LTK 本身仍然不经过空口。',
        authMethod === 'justworks'
          ? 'Just Works 链路已加密但未认证，因此只达到 Mode 1, Level 2。绑定仍会保存 LTK / IRK，供下次直接加密。'
          : 'Numeric Comparison / Passkey 完成了 MITM 认证，结合 LESC 加密达到 Mode 1, Level 4。',
        '因为协商了 Bonding=1，两端把 LTK 与 IRK 写入 NVS。之后断线重连可以直接取出 LTK 加密，不必重新配对。',
      ],
      insight: {
        title: authMethod === 'justworks' ? 'Just Works 的安全等级' : 'Level 4 的含义',
        text:
          authMethod === 'justworks'
            ? '未认证的 LESC 加密对应 Mode 1 Level 2；它能防被动窃听，但不能防中间人。绑定信息仍会持久化。'
            : 'LESC + MITM 认证 + 128-bit 加密对应 Mode 1 Level 4。LTK 由本地派生后直接写入 NVS，全程未在空口出现。',
      },
      facts: [
        `Mode 1 · Level ${level}`,
        'AES-CCM 128-bit',
        'LTK → NVS',
        'IRK → NVS',
      ],
      focusLayers: ['gap', 'nvs'],
      state: step6State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'LL_ENC_REQ · 启动加密',
          protocol: 'GAP',
          encrypted: true,
          startAt: 0,
          duration: 900,
          detail: '启动链路加密：双方使用本地派生的 LTK 派生会话密钥，空口不出现 LTK。',
        },
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'LL_ENC_RSP · 密钥就绪',
          protocol: 'GAP',
          encrypted: true,
          startAt: 1100,
          duration: 900,
          detail: 'LL_ENC_RSP：会话密钥就绪，AES-CCM 128-bit 链路加密开始。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'GAP',
          text: 'Central → Peripheral: LL_ENC_REQ（使用本地 LTK 派生会话密钥，LTK 不出现在空口）',
          tone: 'info',
        },
        {
          at: 1050,
          tag: 'GAP',
          text: 'Peripheral → Central: LL_ENC_RSP · AES-CCM 128-bit 会话密钥就绪',
          tone: 'info',
        },
        {
          at: 1950,
          tag: 'GAP',
          text: `链路进入加密状态 · Security Mode 1, Level ${level}`,
          tone: 'ok',
        },
        {
          at: 2200,
          tag: 'NVS',
          text: `Bonding=1：双方 NVS 写入 LTK ${LTK_SHORT}`,
          tone: 'ok',
        },
        {
          at: 2450,
          tag: 'NVS',
          text: `双方 NVS 保存 IRK ${IRK_SHORT}（供之后解析 Peripheral RPA）`,
          tone: 'ok',
        },
      ],
      airNote: 'AES-CCM 加密链路 · LTK 不出现在空口',
      duration: 3250,
    });

    const step7State = nextState(step6State, {
      readSuccess: true,
      attDenied: false,
      lastRead: '0x02（已锁定）',
    });
    add({
      title: '恢复业务通信',
      summary:
        authMethod === 'justworks'
          ? '加密通道建立后重新发送 ATT 读取并成功；注意该链路未认证，高敏感特征仍应要求 MITM。'
          : 'Central 自动重发最初的 ATT 读取，在已加密、已认证的通道内成功拿到门锁状态。',
      detail: [
        'Central 的应用层再次通过 GATT 请求门锁状态 Characteristic（handle 0x0024）；回想最初被拒绝的 Read Request：现在链路已经加密，ATT 权限检查可以通过。',
        'Central 自动重发同一请求，Peripheral 返回特征值，业务恢复正常。整个升级过程对上层业务是透明的。',
      ],
      insight: {
        title: '安全升级的业务闭环',
        text:
          authMethod === 'justworks'
            ? 'Just Works 只满足 Encryption 要求；对权限标记为 Authentication 的高敏感特征，仍应拒绝未认证链路。'
            : 'ATT 拒绝触发配对，配对完成后再恢复原来的请求。应用层只感知到一次稍晚成功的读取。',
      },
      facts: ['重发 Read Request', 'ATT · CID 0x0004', 'AES-CCM 加密', '业务恢复'],
      focusLayers: ['att', 'gatt'],
      state: step7State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Read Request · 0x0024',
          protocol: 'ATT',
          encrypted: true,
          startAt: 0,
          duration: 900,
          detail: '在加密通道内重新发送 ATT Read Request；此时链路已满足安全要求。',
        },
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Read Response · 0x02',
          protocol: 'ATT',
          encrypted: true,
          startAt: 1050,
          duration: 900,
          detail: '门锁状态 = 0x02（已锁定）；数据受 AES-CCM 完整性保护。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'ATT',
          text: '加密通道重发 Read Request handle 0x0024（门锁状态）',
          tone: 'info',
        },
        {
          at: 950,
          tag: 'ATT',
          text:
            authMethod === 'justworks'
              ? '权限检查通过：链路已加密（未认证，仅满足 Encryption 要求）'
              : '权限检查通过：链路已加密且已认证',
          tone: authMethod === 'justworks' ? 'warn' : 'ok',
        },
        {
          at: 2000,
          tag: 'ATT',
          text: 'Read Response: 0x02（已锁定）· 业务恢复',
          tone: 'ok',
        },
      ],
      duration: 2850,
    });

    return steps;
  }

  if (scenarioId === 'reconnect') {
    const initial = makeState({
      connected: false,
      encrypted: false,
      bonded: true,
      securityLevel: 1,
      authenticated: true,
      centralKeys: bondedKeys(),
      peripheralKeys: bondedKeys(),
      derived: true,
      scanning: true,
      advertising: false,
      rpa: null,
      rpaResolved: false,
    });

    const step1State = nextState(initial, {
      advertising: true,
      scanning: true,
      rpa: RPA_ADDRESS,
      rpaResolved: true,
    });
    add({
      title: '隐私识别：IRK 解析 RPA',
      summary: 'Peripheral 使用随机地址广播；Central 在后台用 NVS 中的 IRK 解析出它正是 Lock_01。',
      detail: [
        '为了隐私，Peripheral 不再使用固定地址，而是用 IRK 生成可解析私有地址（RPA）再广播。地址每次重连都可以变化。',
        'Central 在后台扫描到广播后，取出 NVS 中绑定阶段保存的 IRK，对 RPA 做哈希解析。命中后即可确认这是已绑定的 Lock_01，无需用户手动选择。',
      ],
      insight: {
        title: 'IRK 如何找回设备？',
        text: 'RPA 最高两位为 0b01（可解析私有地址）。Central 用 IRK 验证地址中的 prand 与 hash，匹配即认出对端身份。',
      },
      facts: ['RPA 5E:A1…', 'IRK 解析', '无需用户选择'],
      focusLayers: ['gap', 'nvs'],
      state: step1State,
      packets: [
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'ADV_IND · RPA',
          protocol: 'GAP',
          broadcast: true,
          startAt: 0,
          duration: 1100,
          detail: `广播地址 ${RPA_ADDRESS} 是可解析私有地址（RPA），由 Peripheral 的 IRK 生成。`,
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'NVS',
          text: `Peripheral 使用本机 IRK ${IRK_SHORT} 生成随机地址 ${RPA_ADDRESS}`,
          tone: 'info',
        },
        {
          at: 100,
          tag: 'GAP',
          text: 'Peripheral 广播 ADV_IND · RPA（可解析私有地址）',
          tone: 'info',
        },
        {
          at: 850,
          tag: 'NVS',
          text: `Central 从 NVS 取出已保存的 IRK ${IRK_SHORT}`,
          tone: 'key',
        },
        {
          at: 1250,
          tag: 'GAP',
          text: 'IRK 解析 RPA 命中 → 识别为已绑定设备 Lock_01（后台自动完成）',
          tone: 'ok',
        },
      ],
      airNote: 'IRK 解析 RPA · 后台识别已绑定设备',
      duration: 2500,
    });

    const step2State = nextState(step1State, {
      advertising: false,
      scanning: false,
      connected: true,
      encrypted: false,
      securityLevel: 1,
    });
    add({
      title: '自动发起连接',
      summary: '身份确认后，Central 无需用户点击，自动通过 GAP 发送 CONNECT_IND 重建链路。',
      detail: [
        '解析出目标身份后，Central 直接向该地址发送 CONNECT_IND，用户不会看到“选择设备”的弹窗。',
        '此时链路刚刚建立，仍是明文；真正的“无感回连”发生在下一步：跳过 SMP 直接加密。',
      ],
      insight: {
        title: '自动连接的前提',
        text: '必须先在绑定阶段保存 IRK，才能在后台识别随机地址；否则 RPA 每次变化，Central 无法认出它。',
      },
      facts: ['CONNECT_IND', '自动连接', 'Connected = true'],
      focusLayers: ['gap'],
      state: step2State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'CONNECT_IND · 自动连接',
          protocol: 'GAP',
          startAt: 0,
          duration: 950,
          detail: 'IRK 解析成功后，Central 直接向解析出的地址发起 CONNECT_IND，无需用户交互。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'GAP',
          text: '身份已确认 → Central 自动发起 CONNECT_IND（无用户交互）',
          tone: 'info',
        },
        {
          at: 850,
          tag: 'GAP',
          text: '物理链路重建 · Connected=true · Encrypted=false',
          tone: 'ok',
        },
      ],
      duration: 1900,
    });

    const step3State = nextState(step2State, {
      connected: true,
      encrypted: true,
      securityLevel: 4,
      authenticated: true,
      bonded: true,
      derived: true,
      readSuccess: false,
    });
    add({
      title: '跳过配对，直接加密',
      summary: '两端直接从 NVS 取出已保存的 LTK 启动链路加密；SMP 配对与数字比对全部跳过。',
      detail: [
        '因为绑定阶段已经保存了同一把 LTK，双方不需要再做 ECDH 公钥交换、身份认证与密钥分发。',
        'Central 通过 GAP 启动加密，Peripheral 从 NVS 取出 LTK 匹配。空口上依旧不会出现 LTK，只有加密协商消息。',
      ],
      insight: {
        title: '为什么能跳过配对？',
        text: 'LTK 与 IRK 已经持久化在两端 NVS。回连时只需复用 LTK 直接派生会话密钥，这就是“绑定”带来的秒级回连。',
      },
      facts: ['跳过 SMP', 'NVS LTK 复用', 'Mode 1 · Level 4'],
      focusLayers: ['gap', 'nvs'],
      state: step3State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'LL_ENC_REQ · 复用 LTK',
          protocol: 'GAP',
          encrypted: true,
          startAt: 0,
          duration: 950,
          detail: `直接从 NVS 取出 LTK ${LTK_SHORT} 派生会话密钥；不触发 SMP 配对。`,
        },
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'gap',
          toLayer: 'gap',
          label: 'LL_ENC_RSP · 直接加密',
          protocol: 'GAP',
          encrypted: true,
          startAt: 1100,
          duration: 900,
          detail: '双方使用 NVS 中的同一把 LTK，AES-CCM 会话密钥建立；SMP 配对与数字比对全部跳过。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'NVS',
          text: `双方从 NVS 读取 LTK ${LTK_SHORT}（不启动 SMP 配对）`,
          tone: 'key',
        },
        {
          at: 150,
          tag: 'GAP',
          text: 'Central → Peripheral: LL_ENC_REQ（复用已绑定 LTK，跳过 SMP 与数字比对）',
          tone: 'info',
        },
        {
          at: 1100,
          tag: 'GAP',
          text: 'Peripheral → Central: LL_ENC_RSP · AES-CCM 会话密钥就绪',
          tone: 'info',
        },
        {
          at: 2050,
          tag: 'GAP',
          text: '链路直接进入加密 · Security Mode 1, Level 4 · 无配对弹窗',
          tone: 'ok',
        },
      ],
      airNote: '复用 NVS LTK · 跳过 SMP 配对 · LTK 不出空口',
      duration: 3050,
    });

    const step4State = nextState(step3State, {
      readSuccess: true,
      lastRead: '0x02（已锁定）',
    });
    add({
      title: '秒级业务读写',
      summary: '加密链路直接恢复，ATT 读写正常收发；整个后台回连对业务无感。',
      detail: [
        '链路已加密且保持绑定身份，Central 经 GATT 定位特征值后直接发送 ATT Read Request，Peripheral 在加密通道中返回门锁状态。',
        '对应用层来说，断线重连只是稍微晚一点的响应；没有配对弹窗，也不需要用户再次确认。',
      ],
      insight: {
        title: '自动回连全链路',
        text: 'IRK 解析 RPA → CONNECT_IND → 复用 NVS LTK 直接加密 → ATT 读写。SMP 全程未参与。',
      },
      facts: ['加密 ATT 读写', 'ATT · CID 0x0004', '无弹窗', '后台回连完成'],
      focusLayers: ['att', 'gatt'],
      state: step4State,
      packets: [
        {
          from: 'central',
          to: 'peripheral',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Read Request · 0x0024',
          protocol: 'ATT',
          encrypted: true,
          startAt: 0,
          duration: 850,
          detail: '加密链路下的 ATT Read Request，后台回连对业务透明。',
        },
        {
          from: 'peripheral',
          to: 'central',
          fromLayer: 'att',
          toLayer: 'att',
          label: 'Read Response · 0x02',
          protocol: 'ATT',
          encrypted: true,
          startAt: 1000,
          duration: 850,
          detail: 'ATT Read Response：0x02（已锁定），秒级恢复业务。',
        },
      ],
      logs: [
        {
          at: 0,
          tag: 'ATT',
          text: '加密通道 Read Request handle 0x0024（后台回连对业务透明）',
          tone: 'info',
        },
        {
          at: 1750,
          tag: 'ATT',
          text: 'Read Response: 0x02（已锁定）· 秒级恢复业务',
          tone: 'ok',
        },
        {
          at: 2000,
          tag: 'GAP',
          text: '回连完成：IRK 识别 → CONNECT_IND → LTK 加密 → ATT 读写',
          tone: 'ok',
        },
      ],
      duration: 2450,
    });

    return steps;
  }

  // scenarioId === 'mismatch'
  const initial = makeState({
    connected: false,
    encrypted: false,
    bonded: true,
    securityLevel: 1,
    authenticated: true,
    centralKeys: bondedKeys(),
    peripheralKeys: bondedKeys(),
    derived: true,
    scanning: false,
    advertising: false,
  });

  const clearedState = nextState(initial, {
    centralKeys: emptyKeys(),
    bonded: false,
    mismatch: true,
    peripheralStaleBond: true,
    derived: false,
    authenticated: false,
    securityLevel: 1,
  });
  add({
    title: '单端忽略设备：清空 Central 绑定',
    summary: '模拟用户在手机系统设置里点击“忽略此设备”，只删除 Central 端保存的 LTK / IRK。',
    detail: [
      '绑定是双端契约：Central 与 Peripheral 各自保存一份 LTK 与 IRK。系统“忽略设备”通常只会删除手机本机的密钥。',
      'Peripheral 并不知道手机已经遗忘，仍然保留旧 LTK。这个不一致就是后续 0x06 报错的根因。',
    ],
    insight: {
      title: '绑定必须双端一致',
      text: '只要一端清空、另一端保留旧密钥，下一次加密协商就会因为找不到同一把 LTK 而失败。',
    },
    facts: ['Central NVS → Empty', 'Peripheral NVS → 旧密钥', '单端清除'],
    focusLayers: ['nvs'],
    state: clearedState,
    airNote: 'Central 已清除绑定 · Peripheral 仍保留旧 LTK',
    logs: [
      {
        at: 0,
        tag: 'NVS',
        text: '用户点击“忽略此设备” → Central 删除绑定信息（LTK / IRK = Empty）',
        tone: 'warn',
      },
      {
        at: 650,
        tag: 'NVS',
        text: `Peripheral 仍保留旧绑定：LTK ${LTK_SHORT} / IRK ${IRK_SHORT}`,
        tone: 'warn',
      },
    ],
    duration: 1650,
  });

  const reconnectState = nextState(clearedState, {
    connected: true,
    encrypted: false,
    securityLevel: 1,
    scanning: false,
    advertising: false,
    rpa: RPA_ADDRESS,
  });
  add({
    title: '重新连接：失去 IRK 的身份盲区',
    summary: 'Peripheral 仍以 RPA 广播；Central 已没有 IRK，无法解析身份，只能当作陌生地址建立明文连接。',
    detail: [
      '这次连接仍然可以建立，但 Central 无法用 IRK 认出 Lock_01，也不会触发任何绑定记忆。',
      '链路回到明文状态，下一步尝试加密时问题才会暴露。',
    ],
    insight: {
      title: '失去 IRK 的副作用',
      text: 'Central 丢的不只是 LTK，还有解析 RPA 的 IRK。它既无法识别旧设备，也无法复用旧绑定直接加密。',
    },
    facts: ['RPA 解析失败', 'CONNECT_IND', '明文链路'],
    focusLayers: ['gap'],
    state: reconnectState,
    packets: [
      {
        from: 'peripheral',
        to: 'central',
        fromLayer: 'gap',
        toLayer: 'gap',
        label: 'ADV_IND · RPA',
        protocol: 'GAP',
        broadcast: true,
        startAt: 0,
        duration: 950,
        detail: `Peripheral 仍以 RPA ${RPA_ADDRESS} 广播；Central 已无 IRK，无法解析身份。`,
      },
      {
        from: 'central',
        to: 'peripheral',
        fromLayer: 'gap',
        toLayer: 'gap',
        label: 'CONNECT_IND',
        protocol: 'GAP',
        startAt: 1100,
        duration: 900,
        detail: 'Central 仍发起 CONNECT_IND（按地址连接）；链路先以明文建立。',
      },
    ],
    logs: [
      {
        at: 0,
        tag: 'GAP',
        text: `Peripheral 广播 ADV_IND · RPA ${RPA_ADDRESS}`,
        tone: 'info',
      },
      {
        at: 100,
        tag: 'GAP',
        text: 'Central NVS 已无 IRK → RPA 解析失败，无法识别为已绑定设备',
        tone: 'warn',
      },
      {
        at: 1100,
        tag: 'GAP',
        text: 'Central → Peripheral: CONNECT_IND',
        tone: 'info',
      },
      {
        at: 1900,
        tag: 'GAP',
        text: '链路建立 · Connected=true · Encrypted=false（明文）',
        tone: 'info',
      },
    ],
    duration: 2850,
  });

  const failureState = nextState(reconnectState, {
    connected: false,
    encrypted: false,
    securityLevel: 1,
    mismatch: true,
    peripheralStaleBond: true,
  });
  add({
    title: '加密失败：PIN or Key Missing (0x06)',
    summary: 'Peripheral 仍按旧绑定要求加密；Central 没有 LTK，无法派生会话密钥，返回 0x06 并断开链路。',
    detail: [
      'Peripheral 认为双方仍然绑定，于是发出 Security Request，期望直接复用旧 LTK 加密。',
      'Central 的 NVS 里已经没有 LTK，无法计算会话密钥，只能以 PIN or Key Missing（0x06）拒绝，链路随之断开。',
    ],
    insight: {
      title: '为什么报 0x06？',
      text: '加密要求两端持有同一把 LTK。一端已经忘记，另一端还拿旧绑定来协商，结果就是 PIN or Key Missing 与断链。',
    },
    facts: ['PIN or Key Missing (0x06)', '链路断开', '双端绑定不一致'],
    focusLayers: ['smp', 'gap', 'nvs'],
    state: failureState,
    packets: [
      {
        from: 'peripheral',
        to: 'central',
        fromLayer: 'smp',
        toLayer: 'smp',
        label: 'Security Request',
        protocol: 'SMP',
        startAt: 0,
        duration: 850,
        detail: 'Peripheral 仍认为自己处于绑定状态，向 Central 请求启用加密。',
      },
      {
        from: 'central',
        to: 'peripheral',
        fromLayer: 'gap',
        toLayer: 'gap',
        label: 'LL_REJECT_IND · 0x06',
        protocol: 'LINK',
        error: true,
        startAt: 1000,
        duration: 950,
        detail: 'Central 的 NVS 中没有 LTK，无法派生会话密钥，返回 PIN or Key Missing（0x06）并断开链路。',
      },
    ],
    logs: [
      {
        at: 0,
        tag: 'SMP',
        text: 'Peripheral → Central: Security Request（期望复用旧绑定加密）',
        tone: 'info',
      },
      {
        at: 850,
        tag: 'GAP',
        text: 'Central NVS 无 LTK，无法派生会话密钥',
        tone: 'warn',
      },
      {
        at: 1000,
        tag: 'LINK',
        text: 'Central → Peripheral: PIN or Key Missing (0x06)',
        tone: 'error',
      },
      {
        at: 1950,
        tag: 'GAP',
        text: '加密失败，链路断开 · Connected=false · Encrypted=false',
        tone: 'error',
      },
      {
        at: 2200,
        tag: 'NVS',
        text: '绑定状态不一致：Central=Empty，Peripheral=旧 LTK / IRK',
        tone: 'warn',
      },
    ],
    airNote: 'PIN or Key Missing (0x06) · 加密失败并断开链路',
    duration: 3050,
  });

  add({
    title: '修复：双端同步清除绑定',
    summary: '单端清除无法恢复加密。正确做法是在 Peripheral 侧也清除旧绑定，再重新执行 LESC 配对。',
    detail: [
      '排查时先确认两端 NVS 是否保存着同一份 LTK / IRK。任何一端残留旧密钥，都可能导致 0x06 或反复配对失败。',
      '在演示中清除 Peripheral 的旧绑定，让两端回到一致状态，然后就可以重新走一次完整的 LESC 配对。',
    ],
    insight: {
      title: '工程建议',
      text: '设备端应提供“恢复出厂 / 清除绑定”入口；App 忽略设备时，也应提示用户同步清除设备端绑定，避免单端残留。',
    },
    facts: ['双端清空', '重新配对', '避免 0x06'],
    focusLayers: ['nvs'],
    state: failureState,
    airNote: '双端同步清除绑定 → 重新执行 LESC 配对',
    logs: [
      {
        at: 0,
        tag: 'NVS',
        text: '诊断：Central 与 Peripheral 绑定状态不一致',
        tone: 'warn',
      },
      {
        at: 500,
        tag: 'NVS',
        text: '建议：在 Peripheral 端执行清除绑定（或恢复出厂设置）',
        tone: 'info',
      },
    ],
    repairLog: {
      at: 1700,
      tag: 'NVS',
      text: '已清除 Peripheral 旧绑定：LTK / IRK = Empty；两端现已同步清空，可重新配对',
      tone: 'ok',
    },
    duration: 2200,
  });

  return steps;
}

export function getSteps(scenarioId: ScenarioId, authMethod: AuthMethod): Step[] {
  return buildSteps(scenarioId, authMethod);
}
