import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Boxes,
  Database,
  Fingerprint,
  KeyRound,
  Layers,
  Lock,
  LockKeyhole,
  Network,
  PanelsTopLeft,
  Radio,
  RadioTower,
  ShieldCheck,
  Smartphone,
  Waypoints,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { BleState, LayerId, Packet, Side, Step } from '../types';
import { IRK_FULL, LAYER_INFO, LTK_FULL } from '../data/constants';

interface StageProps {
  state: BleState;
  step: Step;
  currentStep: number;
  totalSteps: number;
  selectedLayer: LayerId | null;
  onSelectLayer: (layer: LayerId) => void;
  replayKey: number;
}

interface ActivePacketState {
  packet: Packet;
  x: number;
  y: number;
  pathD: string;
  progress: number;
}

interface NodePoint {
  x: number;
  y: number;
}

interface ArrivalState {
  side: Side;
  layer: LayerId;
  token: number;
}

const SIDE_LABEL: Record<Side, string> = {
  central: 'Central',
  peripheral: 'Peripheral',
};

const LAYER_ICON: Record<LayerId, typeof Layers> = {
  gap: RadioTower,
  gatt: Boxes,
  smp: ShieldCheck,
  att: Waypoints,
  l2cap: Network,
  nvs: Database,
};

// Official BLE architecture inside each endpoint:
// row 1: GAP | GATT   (high layer, directly facing the application)
// row 2: SMP | ATT    (peers directly above L2CAP)
const PROTOCOL_GRID_ORDER: LayerId[] = ['gap', 'gatt', 'smp', 'att'];

const STACK_LABEL: Record<LayerId, string> = {
  gap: 'GAP',
  gatt: 'GATT',
  smp: 'SMP · LESC',
  att: 'ATT',
  l2cap: 'L2CAP',
  nvs: 'NVS',
};

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function cubicPoint(
  p0: NodePoint,
  p1: NodePoint,
  p2: NodePoint,
  p3: NodePoint,
  t: number,
): NodePoint {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

function getNodePoint(stage: HTMLElement, side: Side, layer: LayerId): NodePoint {
  const stageRect = stage.getBoundingClientRect();
  const node = stage.querySelector<HTMLElement>(`[data-node="${side}-${layer}"]`);
  if (!node) {
    return { x: stageRect.width / 2, y: stageRect.height / 2 };
  }
  const rect = node.getBoundingClientRect();
  const y = rect.top + rect.height / 2 - stageRect.top;
  const x =
    side === 'central'
      ? rect.right - stageRect.left - 2
      : rect.left - stageRect.left + 2;
  return { x, y };
}

function getPacketPath(
  stage: HTMLElement,
  packet: Packet,
): { start: NodePoint; end: NodePoint; pathD: string; controls: [NodePoint, NodePoint] } {
  const start = getNodePoint(stage, packet.from, packet.fromLayer);
  const end = getNodePoint(stage, packet.to, packet.toLayer);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const span = Math.abs(dx);
  let c1: NodePoint;
  let c2: NodePoint;

  if (Math.abs(dy) < 5) {
    const lift = Math.min(62, Math.max(28, span * 0.09));
    c1 = { x: start.x + dx * 0.34, y: start.y - lift };
    c2 = { x: end.x - dx * 0.34, y: end.y - lift };
  } else {
    c1 = { x: start.x + dx * 0.36, y: start.y };
    c2 = { x: end.x - dx * 0.36, y: end.y };
  }

  const pathD = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  return { start, end, pathD, controls: [c1, c2] };
}

function layerDescription(
  side: Side,
  layer: LayerId,
  state: BleState,
): string {
  const keys = side === 'central' ? state.centralKeys : state.peripheralKeys;
  const hasKeys = Boolean(keys.ltk);
  switch (layer) {
    case 'gatt':
      if (side === 'central') {
        return state.readSuccess
          ? '业务读取成功'
          : state.pendingRead
            ? '等待 ATT 响应'
            : 'Service / Characteristic';
      }
      return state.readSuccess
        ? `特征值 · ${state.lastRead ?? '已返回'}`
        : 'Lock Service / 特征值';
    case 'gap':
      if (side === 'central') {
        if (state.connected) return `Mode 1 · Level ${state.securityLevel}`;
        if (state.scanning) return '后台扫描中';
        return '等待广播';
      }
      if (state.connected) return `Mode 1 · Level ${state.securityLevel}`;
      if (state.advertising) return state.rpa ? 'RPA 广播中' : '广播中';
      return '等待广播';
    case 'att':
      if (state.attDenied) return '0x05 权限不足';
      if (state.readSuccess) return '读取成功';
      return '属性读写';
    case 'smp':
      if (state.mismatch) return '绑定状态不一致';
      if (state.derived && !hasKeys && !state.centralKeys.ltk && !state.peripheralKeys.ltk) {
        return 'LTK 已派生（RAM）';
      }
      if (state.encrypted) {
        return state.authenticated ? 'LESC · 已认证' : 'LESC · Just Works';
      }
      if (state.bonded) return '已绑定 · 可复用 LTK';
      return 'LESC · P-256 ECDH';
    case 'l2cap':
      return 'ATT 0x0004 · SMP 0x0006';
    default:
      return '';
  }
}

function applicationDescription(side: Side, state: BleState): string {
  if (side === 'central') {
    return state.readSuccess
      ? '业务请求已成功返回'
      : state.pendingRead
        ? '发起业务请求 · 等待响应'
        : '业务请求发起方';
  }
  return state.readSuccess
    ? `特征值数据 · ${state.lastRead ?? '已返回'}`
    : 'Service / Characteristic 存储方';
}

function DeviceStack({
  side,
  state,
  selectedLayer,
  onSelectLayer,
  focusLayers,
  active,
  arrival,
}: {
  side: Side;
  state: BleState;
  selectedLayer: LayerId | null;
  onSelectLayer: (layer: LayerId) => void;
  focusLayers: LayerId[];
  active: ActivePacketState | null;
  arrival: ArrivalState | null;
}) {
  const keys = side === 'central' ? state.centralKeys : state.peripheralKeys;
  const hasKeys = Boolean(keys.ltk);
  const pendingKeys =
    state.derived && !state.centralKeys.ltk && !state.peripheralKeys.ltk;
  const staleBond = side === 'peripheral' && state.peripheralStaleBond;

  const linkChip = state.connected
    ? { text: '已连接', tone: 'ok' }
    : side === 'peripheral' && state.advertising
      ? { text: '广播中', tone: 'warn' }
      : side === 'central' && state.scanning
        ? { text: '扫描中', tone: 'info' }
        : { text: '未连接', tone: 'muted' };

  const bondChip = staleBond
    ? { text: '旧绑定', tone: 'warn' }
    : state.bonded
      ? { text: '已绑定', tone: 'ok' }
      : { text: '未绑定', tone: 'muted' };

  const keyStatus = staleBond ? '旧绑定' : hasKeys ? '已绑定' : pendingKeys ? '待写入' : 'Empty';
  const keyStatusTone = staleBond
    ? 'warn'
    : hasKeys
      ? 'ok'
      : pendingKeys
        ? 'info'
        : 'muted';

  const headerDotClass = state.connected
    ? 'is-online'
    : state.advertising || state.scanning
      ? 'is-active'
      : '';

  const renderLayer = (layer: LayerId, extraClass?: string) => {
    const Icon = LAYER_ICON[layer];
    const info = LAYER_INFO[layer];
    const selected = selectedLayer === layer;
    const focused = focusLayers.includes(layer);
    const sending =
      active?.packet.from === side && active.packet.fromLayer === layer;
    const receiving =
      active?.packet.to === side && active.packet.toLayer === layer;
    const arrived = arrival?.side === side && arrival.layer === layer;
    const muted = layer === 'smp' && state.mismatch;

    return (
      <button
        key={layer}
        type="button"
        data-node={`${side}-${layer}`}
        className={[
          'layer-row',
          `layer-${layer}`,
          extraClass ?? '',
          selected ? 'is-selected' : '',
          focused ? 'is-focused' : '',
          sending ? 'is-sending' : '',
          receiving ? 'is-receiving' : '',
          arrived ? 'is-arrived' : '',
          muted ? 'is-muted' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={() => onSelectLayer(layer)}
        aria-pressed={selected}
        aria-label={`${info.name}：${info.role}`}
        title={`${info.name} · ${info.role}`}
      >
        <span className="layer-glyph">
          <Icon size={17} strokeWidth={2} />
        </span>
        <span className="layer-copy">
          <span className="layer-name">{STACK_LABEL[layer]}</span>
          <span className="layer-desc">
            {layerDescription(side, layer, state)}
          </span>
        </span>
        <span className="layer-tail" aria-hidden="true">
          {layer === 'gap' && state.connected ? (
            state.encrypted ? (
              <Lock size={13} />
            ) : (
              <Wifi size={13} />
            )
          ) : layer === 'att' && state.attDenied ? (
            <AlertTriangle size={13} />
          ) : layer === 'smp' && state.authenticated ? (
            <ShieldCheck size={13} />
          ) : (
            <span className="layer-port" />
          )}
        </span>
      </button>
    );
  };

  return (
    <article className={`device-card ${side}`} data-side={side}>
      <header className="device-head">
        <div className="device-avatar">
          {side === 'central' ? <Smartphone size={24} /> : <LockKeyhole size={24} />}
        </div>
        <div className="device-identity">
          <span className="device-role">
            {side === 'central' ? 'Central · 中心设备' : 'Peripheral · 外围设备'}
          </span>
          <h2>{side === 'central' ? 'Phone · 手机' : 'Lock_01 · 智能门锁'}</h2>
        </div>
        <span
          className={`device-dot ${headerDotClass}`}
          title={
            state.connected
              ? '链路已连接'
              : state.advertising
                ? '正在广播'
                : state.scanning
                  ? '正在扫描'
                  : '未连接'
          }
        />
      </header>

      <div className="device-chips">
        <span className={`mini-chip tone-${linkChip.tone}`}>{linkChip.text}</span>
        <span className={`mini-chip tone-${state.encrypted ? 'secure' : 'muted'}`}>
          {state.encrypted ? <Lock size={11} /> : <WifiOff size={11} />}
          {state.encrypted ? '已加密' : '明文'}
        </span>
        <span className={`mini-chip tone-${bondChip.tone}`}>{bondChip.text}</span>
      </div>

      <div className="layer-stack">
        <div className="app-strip" aria-label="Application 应用层">
          <span className="app-strip-icon">
            <PanelsTopLeft size={14} />
          </span>
          <span className="app-strip-copy">
            <span className="app-strip-title">Application · 应用层</span>
            <span className="app-strip-desc">
              {applicationDescription(side, state)}
            </span>
          </span>
        </div>

        <div className="protocol-grid">
          {PROTOCOL_GRID_ORDER.map((layer) => renderLayer(layer))}
        </div>

        {renderLayer('l2cap', 'l2cap-row')}

        <button
          type="button"
          data-node={`${side}-nvs`}
          className={[
            'keystore',
            selectedLayer === 'nvs' ? 'is-selected' : '',
            focusLayers.includes('nvs') ? 'is-focused' : '',
            staleBond ? 'is-stale' : '',
            pendingKeys ? 'is-pending' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          onClick={() => onSelectLayer('nvs')}
          aria-pressed={selectedLayer === 'nvs'}
          aria-label={`NVS 密钥库：${keyStatus}`}
        >
          <span className="keystore-head">
            <span className="keystore-title">
              <Database size={15} />
              NVS · 密钥库
            </span>
            <span className={`keystore-status tone-${keyStatusTone}`}>{keyStatus}</span>
          </span>

          <span className="key-row">
            <span className="key-label">
              <KeyRound size={12} />
              LTK
            </span>
            <span
              className={`key-value ${keys.ltk ? 'has-key' : 'is-empty'}`}
              title={keys.ltk ? LTK_FULL : 'NVS 中尚未保存 LTK'}
            >
              {keys.ltk ?? 'Empty'}
            </span>
          </span>
          <span className="key-row">
            <span className="key-label">
              <Fingerprint size={12} />
              IRK
            </span>
            <span
              className={`key-value ${keys.irk ? 'has-key' : 'is-empty'}`}
              title={keys.irk ? IRK_FULL : 'NVS 中尚未保存 IRK'}
            >
              {keys.irk ?? 'Empty'}
            </span>
          </span>

          <span className="keystore-foot">
            {staleBond
              ? '仍保留旧 LTK / IRK · 等待双端同步清除'
              : pendingKeys
                ? 'LTK 仅存于 RAM，尚未写入 NVS'
                : hasKeys
                  ? '已持久化 · 重连可直接复用'
                  : '无绑定密钥'}
          </span>
        </button>
      </div>
    </article>
  );
}

function Telemetry({
  state,
  currentStep,
  totalSteps,
}: {
  state: BleState;
  currentStep: number;
  totalSteps: number;
}) {
  const chips = [
    { label: 'Connected', value: state.connected, activeClass: 'is-on' },
    { label: 'Encrypted', value: state.encrypted, activeClass: 'is-secure' },
    { label: 'Bonded', value: state.bonded, activeClass: 'is-on' },
  ];
  return (
    <div className="telemetry">
      <div className="telemetry-left">
        <span className="telemetry-title">
          <Activity size={14} />
          链路遥测
        </span>
        <div className="telemetry-chips">
          {chips.map((chip) => (
            <span
              key={chip.label}
              className={`tele-chip ${chip.value ? chip.activeClass : ''}`}
            >
              <span className="tele-dot" />
              {chip.label} = {String(chip.value)}
            </span>
          ))}
          <span className={`tele-chip level-chip ${state.encrypted ? 'is-secure' : ''}`}>
            Mode 1 · Level {state.securityLevel}
          </span>
        </div>
      </div>
      <div className="telemetry-right">
        <span className="telemetry-step">
          Step <strong>{currentStep + 1}</strong> / {totalSteps}
        </span>
      </div>
    </div>
  );
}

function AirChannel({
  state,
  step,
  active,
}: {
  state: BleState;
  step: Step;
  active: ActivePacketState | null;
}) {
  const direction = active
    ? `${SIDE_LABEL[active.packet.from]} → ${SIDE_LABEL[active.packet.to]}`
    : '';

  return (
    <aside
      className={[
        'air-channel',
        state.encrypted ? 'is-secure' : '',
        active?.packet.error ? 'is-alert' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label="空中信道"
    >
      <div className="air-head">
        <span className="air-title">
          <RadioTower size={14} />
          <span className="air-title-text">AIR INTERFACE</span>
        </span>
        <span className={`air-mode ${state.encrypted ? 'is-secure' : ''}`}>
          {state.encrypted ? <LockKeyhole size={12} /> : <Radio size={12} />}
          <span className="air-mode-text">
            {state.encrypted ? 'ENCRYPTED' : 'PLAINTEXT'}
          </span>
        </span>
      </div>

      <div className="air-scene" aria-hidden="true">
        <div className="air-rings">
          <span />
          <span />
          <span />
          <span />
        </div>
        <div className="air-ticks">
          <span>ch 37</span>
          <span>ch 38</span>
          <span>ch 39</span>
        </div>
        <span className="air-band">2.4 GHz</span>
        {state.encrypted && (
          <div className="air-lockmark">
            <LockKeyhole size={42} strokeWidth={1.4} />
            <span>AES-CCM</span>
          </div>
        )}
        {!state.encrypted && !active && (
          <div className="air-listen">
            <span className="air-listen-dot" />
            <span>RX</span>
          </div>
        )}
      </div>

      {step.airNote && (
        <div className="air-note">
          <span className="air-note-mark" />
          {step.airNote}
        </div>
      )}

      <div className="air-readout" aria-live="polite">
        {active ? (
          <>
            <div className="air-readout-head">
              <span className={`proto-chip proto-${active.packet.protocol.toLowerCase()}`}>
                {active.packet.protocol}
              </span>
              <span className="air-direction">{direction}</span>
            </div>
            <p className="air-readout-title">{active.packet.label}</p>
            <p className="air-readout-detail">{active.packet.detail}</p>
          </>
        ) : (
          <>
            <div className="air-readout-head">
              <span className="air-readout-kicker">信道状态</span>
              <span className="air-link-state">
                {state.connected
                  ? 'LINK UP'
                  : state.advertising
                    ? 'ADVERTISING'
                    : state.scanning
                      ? 'SCANNING'
                      : 'IDLE'}
              </span>
            </div>
            <p className="air-readout-title">
              {state.encrypted
                ? '加密链路 · 载荷受 AES-CCM 保护'
                : state.connected
                  ? '明文链路 · ATT 载荷可直接观察'
                  : '空中信道空闲 · 等待广播或连接'}
            </p>
            <p className="air-readout-detail">
              {state.encrypted
                ? '空口只传输加密后的载荷与加密协商消息，LTK 本身不会出现。'
                : state.connected
                  ? '此时链路仍未加密，敏感操作暂不可用；ATT 会拒绝受保护的请求。'
                  : '播放演示，观察数据包胶囊从对应协议层发出并抵达对端。'}
            </p>
          </>
        )}
      </div>

      <div className="air-legend">
        <span>
          <i className="legend-dot plain" /> 明文
        </span>
        <span>
          <i className="legend-dot lock" /> 加密
        </span>
        <span>
          <i className="legend-dot error" /> 错误
        </span>
      </div>
    </aside>
  );
}

export default function Stage({
  state,
  step,
  currentStep,
  totalSteps,
  selectedLayer,
  onSelectLayer,
  replayKey,
}: StageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<ActivePacketState | null>(null);
  const [arrival, setArrival] = useState<ArrivalState | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    let cancelled = false;
    let rafId = 0;
    const timers: number[] = [];

    setActive(null);
    setArrival(null);

    const animatePacket = (packet: Packet) => {
      if (cancelled) return;
      const { pathD, controls, start, end } = getPacketPath(stage, packet);
      const startedAt = performance.now();

      const frame = (now: number) => {
        if (cancelled) return;
        const raw = Math.min(1, (now - startedAt) / packet.duration);
        const eased = easeInOutCubic(raw);
        const point = cubicPoint(start, controls[0], controls[1], end, eased);
        setActive({
          packet,
          x: point.x,
          y: point.y,
          pathD,
          progress: raw,
        });

        if (raw < 1) {
          rafId = requestAnimationFrame(frame);
        } else {
          setActive(null);
          setArrival({ side: packet.to, layer: packet.toLayer, token: now });
          timers.push(
            window.setTimeout(() => {
              if (!cancelled) setArrival(null);
            }, 520),
          );
        }
      };

      rafId = requestAnimationFrame(frame);
    };

    const kickoff = requestAnimationFrame(() => {
      if (cancelled) return;
      for (const packet of step.packets) {
        timers.push(
          window.setTimeout(() => animatePacket(packet), packet.startAt),
        );
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(kickoff);
      cancelAnimationFrame(rafId);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [step.id, step.packets, replayKey]);

  const trailColor = active
    ? active.packet.error
      ? '#FF7D6E'
      : active.packet.encrypted
        ? '#FFD17A'
        : active.packet.key
          ? '#C9B2FF'
          : active.packet.broadcast
            ? '#8FE4FF'
            : '#78E3DA'
    : '#78E3DA';

  return (
    <section className="stage-shell" aria-label="双端协议栈演示舞台">
      <Telemetry state={state} currentStep={currentStep} totalSteps={totalSteps} />

      <div className="stage" ref={stageRef}>
        <DeviceStack
          side="central"
          state={state}
          selectedLayer={selectedLayer}
          onSelectLayer={onSelectLayer}
          focusLayers={step.focusLayers}
          active={active}
          arrival={arrival}
        />

        <AirChannel state={state} step={step} active={active} />

        <DeviceStack
          side="peripheral"
          state={state}
          selectedLayer={selectedLayer}
          onSelectLayer={onSelectLayer}
          focusLayers={step.focusLayers}
          active={active}
          arrival={arrival}
        />

        <svg className="stage-trail" aria-hidden="true">
          {active && (
            <>
              <path d={active.pathD} className="trail-base" />
              <path
                d={active.pathD}
                className="trail-progress"
                pathLength={1}
                strokeDasharray={1}
                strokeDashoffset={1 - active.progress}
                style={{ stroke: trailColor }}
              />
            </>
          )}
        </svg>

        {active && (
          <div
            className={[
              'packet-pill',
              `proto-${active.packet.protocol.toLowerCase()}`,
              active.packet.encrypted ? 'is-encrypted' : '',
              active.packet.error ? 'is-error' : '',
              active.packet.key ? 'is-key' : '',
              active.packet.broadcast ? 'is-broadcast' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={{
              transform: `translate(${active.x}px, ${active.y}px) translate(-50%, -50%)`,
            }}
            role="status"
            aria-live="assertive"
          >
            <span className="packet-icon" aria-hidden="true">
              {active.packet.error ? (
                <AlertTriangle size={13} />
              ) : active.packet.encrypted ? (
                <LockKeyhole size={13} />
              ) : active.packet.key ? (
                <KeyRound size={13} />
              ) : active.packet.broadcast ? (
                <RadioTower size={13} />
              ) : active.packet.from === 'central' ? (
                <ArrowRight size={13} />
              ) : (
                <ArrowLeft size={13} />
              )}
            </span>
            <span className="packet-label">{active.packet.label}</span>
          </div>
        )}
      </div>
    </section>
  );
}
