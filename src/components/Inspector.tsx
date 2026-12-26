import { Fragment, useEffect, useRef } from 'react';
import {
  ArrowRight,
  Boxes,
  Check,
  CheckCircle2,
  Database,
  Eraser,
  Layers,
  Lightbulb,
  Network,
  RadioTower,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Waypoints,
} from 'lucide-react';
import type {
  AuthMethod,
  LayerId,
  LogEntry,
  ScenarioId,
  Step,
} from '../types';
import { LAYER_INFO, PASSKEY_CODE, NUMERIC_CODE } from '../data/constants';

const LAYER_ICONS: Record<LayerId, typeof Layers> = {
  gap: RadioTower,
  gatt: Boxes,
  smp: ShieldCheck,
  att: Waypoints,
  l2cap: Network,
  nvs: Database,
};

interface BriefProps {
  step: Step;
  steps: Step[];
  currentStep: number;
  authMethod: AuthMethod;
  authConfirmed: boolean;
  requiresConfirm: boolean;
  scenarioId: ScenarioId;
  repaired: boolean;
  isStepLocked: (index: number) => boolean;
  onSelectStep: (index: number) => void;
  onReplay: () => void;
  onOpenConfirm: () => void;
  onRepair: () => void;
  onJumpToPairing: () => void;
}

export function StepBrief({
  step,
  steps,
  currentStep,
  authMethod,
  authConfirmed,
  requiresConfirm,
  scenarioId,
  repaired,
  isStepLocked,
  onSelectStep,
  onReplay,
  onOpenConfirm,
  onRepair,
  onJumpToPairing,
}: BriefProps) {
  const showAuthBanner = requiresConfirm && !authConfirmed;
  const showConfirmedBanner = requiresConfirm && authConfirmed;
  const showRepair = scenarioId === 'mismatch' && currentStep === steps.length - 1;

  return (
    <section className="panel brief-panel" aria-label="当前步骤解说">
      <div className="panel-head">
        <span className="panel-label">
          <span className="panel-mark" />
          步骤解说
        </span>
        <button
          type="button"
          className="icon-text-btn"
          onClick={onReplay}
          title="重播当前步骤动画与日志"
        >
          <RotateCcw size={13} />
          重播
        </button>
      </div>

      <div className="step-rail" aria-label="场景步骤">
        {steps.map((item, index) => {
          const locked = isStepLocked(index);
          const isCurrent = index === currentStep;
          const isDone = index < currentStep;
          return (
            <Fragment key={item.id}>
              {index > 0 && (
                <span
                  className={`step-connector ${index <= currentStep ? 'is-done' : ''}`}
                />
              )}
              <button
                type="button"
                className={[
                  'step-node',
                  isCurrent ? 'is-current' : '',
                  isDone ? 'is-done' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={locked}
                onClick={() => onSelectStep(index)}
                title={locked ? '请先完成身份认证' : item.title}
                aria-label={`第 ${index + 1} 步：${item.title}`}
                aria-current={isCurrent ? 'step' : undefined}
              >
                {isDone ? <Check size={12} strokeWidth={3} /> : index + 1}
              </button>
            </Fragment>
          );
        })}
      </div>

      <div className="brief-kicker">
        STEP {String(currentStep + 1).padStart(2, '0')} /{' '}
        {String(steps.length).padStart(2, '0')}
      </div>
      <h2 className="brief-title">{step.title}</h2>
      <p className="brief-summary">{step.summary}</p>

      <div className="brief-detail">
        {step.detail.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>

      {step.insight && (
        <div className="insight-box">
          <div className="insight-title">
            <Lightbulb size={15} />
            {step.insight.title}
          </div>
          <p>{step.insight.text}</p>
        </div>
      )}

      {step.facts && step.facts.length > 0 && (
        <div className="fact-row">
          {step.facts.map((fact) => (
            <span className="fact-chip" key={fact}>
              {fact}
            </span>
          ))}
        </div>
      )}

      {showAuthBanner && (
        <div className="confirm-banner">
          <div>
            <strong>
              {authMethod === 'numeric' ? '等待用户确认比对码' : '等待 Central 输入 Passkey'}
            </strong>
            <p>
              {authMethod === 'numeric'
                ? `两端屏幕显示 ${NUMERIC_CODE}，请确认数字一致。`
                : `外设屏幕显示 ${PASSKEY_CODE}，请在弹窗中输入相同数字。`}
            </p>
          </div>
          <button type="button" className="btn-accent" onClick={onOpenConfirm}>
            {authMethod === 'numeric' ? '打开比对卡片' : '输入 Passkey'}
          </button>
        </div>
      )}

      {showConfirmedBanner && (
        <div className="confirmed-banner">
          <CheckCircle2 size={16} />
          <span>
            已完成 {authMethod === 'numeric' ? 'Numeric Comparison' : 'Passkey Entry'}{' '}
            认证，MITM 防护生效
          </span>
        </div>
      )}

      {showRepair && (
        <div className={`repair-box ${repaired ? 'is-done' : ''}`}>
          <div className="repair-copy">
            <strong>
              {repaired ? '两端绑定已同步清空' : '需要同步清除 Peripheral 旧绑定'}
            </strong>
            <p>
              {repaired
                ? 'Central 与 Peripheral 的 NVS 现在都是 Empty，可以重新执行 LESC 配对。'
                : '仅 Central 忽略设备不够：外设仍保留旧 LTK 时会继续触发 0x06。'}
            </p>
          </div>
          {repaired ? (
            <button type="button" className="btn-secondary" onClick={onJumpToPairing}>
              前往 LESC 配对场景
              <ArrowRight size={14} />
            </button>
          ) : (
            <button type="button" className="btn-accent" onClick={onRepair}>
              <Eraser size={14} />
              清除 Peripheral 旧绑定
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function LayerCard({ layerId }: { layerId: LayerId }) {
  const info = LAYER_INFO[layerId];
  const Icon = LAYER_ICONS[layerId];
  return (
    <section className={`panel layer-panel layer-${layerId}`} aria-label="协议层职责说明">
      <div className="panel-head">
        <span className="panel-label">
          <Layers size={14} />
          协议层职责
        </span>
        <span className={`layer-pill layer-${layerId}`}>{info.shortName}</span>
      </div>

      <div className="layer-card-head">
        <span className="layer-card-icon">
          <Icon size={22} />
        </span>
        <div>
          <h3>{info.name}</h3>
          <span>{info.role}</span>
        </div>
      </div>

      <p className="layer-summary">{info.summary}</p>

      <ul className="layer-duties">
        {info.duties.map((duty) => (
          <li key={duty}>
            <span className="duty-dot" />
            {duty}
          </li>
        ))}
      </ul>

      <div className="layer-note">
        <Lightbulb size={14} />
        <span>{info.note}</span>
      </div>
      <p className="layer-hint">点击左右协议栈任意层，可切换查看对应职责</p>
    </section>
  );
}

export function LogStream({ logs }: { logs: LogEntry[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [logs.length]);

  return (
    <section className="panel log-panel" aria-label="实时协议抓包日志">
      <div className="panel-head log-panel-head">
        <span className="panel-label">
          <Terminal size={14} />
          抓包日志
        </span>
        <span className="log-live">
          <span className="log-live-dot" />
          LIVE
        </span>
      </div>

      <div className="log-legend-row">
        <span className="log-legend-item tag-gap">GAP</span>
        <span className="log-legend-item tag-att">ATT</span>
        <span className="log-legend-item tag-smp">SMP</span>
        <span className="log-legend-item tag-nvs">NVS</span>
        <span className="log-legend-item tag-link">LINK</span>
        <span className="log-source">HCI / Sniffer</span>
      </div>

      <div className="log-scroll" ref={scrollRef}>
        {logs.length === 0 ? (
          <div className="log-empty">
            <Terminal size={18} />
            <span>等待协议事件…</span>
          </div>
        ) : (
          logs.map((log) => (
            <div
              key={log.id}
              className={`log-row tone-${log.tone ?? 'info'}`}
            >
              <span className="log-time">{log.timestamp}</span>
              <span className={`log-tag tag-${log.tag.toLowerCase()}`}>
                {log.tag}
              </span>
              <span className="log-text">{log.text}</span>
            </div>
          ))
        )}
      </div>

      <div className="log-foot">
        <span>{logs.length} 条协议事件</span>
        <span>与动画实时联动</span>
      </div>
    </section>
  );
}
