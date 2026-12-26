import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  ChevronDown,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import Stage from './components/Stage';
import { LayerCard, LogStream, StepBrief } from './components/Inspector';
import AuthModal from './components/AuthModal';
import { getSteps } from './data/scenarios';
import { AUTH_OPTIONS, SCENARIOS } from './data/constants';
import type { AuthMethod, LayerId, LogEntry, ScenarioId } from './types';

const DEFAULT_AUTH: AuthMethod = 'numeric';

export default function App() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('connection');
  const [authMethod, setAuthMethod] = useState<AuthMethod>(DEFAULT_AUTH);
  const [currentStep, setCurrentStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const [authConfirmed, setAuthConfirmed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [repaired, setRepaired] = useState(false);
  const [selectedLayer, setSelectedLayer] = useState<LayerId | null>(null);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [revealedConfirmIds, setRevealedConfirmIds] = useState<Set<string>>(
    new Set(),
  );

  const effectiveAuth = scenarioId === 'pairing' ? authMethod : DEFAULT_AUTH;
  const steps = useMemo(
    () => getSteps(scenarioId, effectiveAuth),
    [scenarioId, effectiveAuth],
  );
  const safeStep = Math.min(currentStep, steps.length - 1);
  const step = steps[safeStep];
  const authStepIndex = steps.findIndex((item) => Boolean(item.requiresConfirm));
  const scenarioMeta =
    SCENARIOS.find((item) => item.id === scenarioId) ?? SCENARIOS[0];
  const lastStepIndex = steps.length - 1;

  const isStepLocked = useCallback(
    (index: number) => {
      if (index < 0 || index >= steps.length) return true;
      if (authStepIndex === -1) return false;
      if (!authConfirmed && index > authStepIndex) return true;
      return false;
    },
    [authStepIndex, authConfirmed, steps.length],
  );

  const resetFlow = useCallback((stopPlayback = true) => {
    setCurrentStep(0);
    setAuthConfirmed(false);
    setRepaired(false);
    setRevealedIds(new Set());
    setRevealedConfirmIds(new Set());
    setModalOpen(false);
    setReplayKey((key) => key + 1);
    if (stopPlayback) setPlaying(false);
  }, []);

  const goToStep = useCallback(
    (target: number, options?: { auto?: boolean }) => {
      if (target < 0 || target >= steps.length) return;
      if (target === currentStep) return;
      if (isStepLocked(target)) return;
      if (!options?.auto) setPlaying(false);
      if (authStepIndex !== -1 && target <= authStepIndex) {
        setAuthConfirmed(false);
        setRevealedConfirmIds(new Set());
      }
      if (scenarioId === 'mismatch' && target < lastStepIndex) {
        setRepaired(false);
      }
      setCurrentStep(target);
    },
    [
      authStepIndex,
      currentStep,
      isStepLocked,
      lastStepIndex,
      scenarioId,
      steps.length,
    ],
  );

  const handleSelectScenario = (nextScenario: ScenarioId) => {
    if (nextScenario !== scenarioId) {
      setScenarioId(nextScenario);
    }
    resetFlow(true);
  };

  const handleAuthMethodChange = (nextMethod: AuthMethod) => {
    setAuthMethod(nextMethod);
    if (scenarioId === 'pairing') {
      resetFlow(true);
    }
  };

  const handlePlayToggle = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (safeStep >= lastStepIndex) {
      resetFlow(false);
    } else if (step.requiresConfirm && !authConfirmed) {
      setModalOpen(true);
    }
    setPlaying(true);
  };

  const handleNext = () => {
    if (safeStep >= lastStepIndex) return;
    if (step.requiresConfirm && !authConfirmed) {
      setModalOpen(true);
      return;
    }
    goToStep(safeStep + 1);
  };

  const handlePrev = () => {
    if (safeStep <= 0) return;
    goToStep(safeStep - 1);
  };

  const handleReset = () => {
    resetFlow(true);
  };

  const handleReplay = () => {
    setRevealedIds(new Set());
    setRevealedConfirmIds(new Set());
    setReplayKey((key) => key + 1);
  };

  const handleConfirmAuth = () => {
    setAuthConfirmed(true);
    setModalOpen(false);
  };

  const handleRepair = () => {
    setRepaired(true);
  };

  const handleJumpToPairing = () => {
    setScenarioId('pairing');
    resetFlow(true);
  };

  // Auto-play timer. It pauses naturally at the confirmation step until the
  // user clicks "confirm"; then it schedules the next step.
  useEffect(() => {
    if (!playing) return;
    if (safeStep >= lastStepIndex) return;
    if (step.requiresConfirm && !authConfirmed) return;
    const timer = window.setTimeout(() => {
      setCurrentStep((previous) =>
        Math.min(previous + 1, lastStepIndex),
      );
    }, step.duration + 700);
    return () => window.clearTimeout(timer);
  }, [
    playing,
    safeStep,
    lastStepIndex,
    step.id,
    step.duration,
    step.requiresConfirm,
    authConfirmed,
  ]);

  useEffect(() => {
    if (playing && safeStep >= lastStepIndex) {
      setPlaying(false);
    }
  }, [playing, safeStep, lastStepIndex]);

  // Open the auth dialog when arriving at the confirmation step.
  useEffect(() => {
    if (step.requiresConfirm && !authConfirmed) {
      setModalOpen(true);
    } else {
      setModalOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);

  // Follow the step's primary focus layer unless the user clicks another layer.
  useEffect(() => {
    setSelectedLayer(step.focusLayers[0] ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);

  // Stagger-reveal logs for the current step so they stay in sync with packets.
  useEffect(() => {
    setRevealedIds(new Set());
    const timers = step.logs.map((log) =>
      window.setTimeout(
        () => {
          setRevealedIds((previous) => {
            const next = new Set(previous);
            next.add(log.id);
            return next;
          });
        },
        Math.max(0, log.at),
      ),
    );
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [step.id, replayKey]);

  // Reveal confirmation logs after the user confirms.
  useEffect(() => {
    if (!authConfirmed) {
      setRevealedConfirmIds(new Set());
      return;
    }
    const confirmLogs = step.confirmLogs;
    if (confirmLogs.length === 0) return;
    const timers = confirmLogs.map((log, index) =>
      window.setTimeout(
        () => {
          setRevealedConfirmIds((previous) => {
            const next = new Set(previous);
            next.add(log.id);
            return next;
          });
        },
        180 + index * 240,
      ),
    );
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [authConfirmed, step.confirmLogs, step.id, replayKey]);

  const effectiveState = useMemo(() => {
    let state = step.state;
    if (step.requiresConfirm && authConfirmed) {
      state = { ...state, authenticated: true };
    }
    if (scenarioId === 'mismatch' && safeStep === lastStepIndex && repaired) {
      state = {
        ...state,
        centralKeys: { ltk: null, irk: null },
        peripheralKeys: { ltk: null, irk: null },
        mismatch: false,
        peripheralStaleBond: false,
        bonded: false,
        authenticated: false,
        derived: false,
      };
    }
    return state;
  }, [step, authConfirmed, scenarioId, safeStep, lastStepIndex, repaired]);

  const visibleLogs = useMemo(() => {
    const list: LogEntry[] = [];
    steps.forEach((item, index) => {
      if (index < safeStep) {
        list.push(...item.logs);
        if (index === authStepIndex && authConfirmed) {
          list.push(...item.confirmLogs);
        }
        if (
          scenarioId === 'mismatch' &&
          index === lastStepIndex &&
          repaired &&
          item.repairLog
        ) {
          list.push(item.repairLog);
        }
      }
    });

    for (const log of step.logs) {
      if (revealedIds.has(log.id)) list.push(log);
    }
    if (step.requiresConfirm && authConfirmed) {
      for (const log of step.confirmLogs) {
        if (revealedConfirmIds.has(log.id)) list.push(log);
      }
    }
    if (
      scenarioId === 'mismatch' &&
      safeStep === lastStepIndex &&
      repaired &&
      step.repairLog
    ) {
      list.push(step.repairLog);
    }
    return list;
  }, [
    steps,
    safeStep,
    authStepIndex,
    authConfirmed,
    revealedIds,
    revealedConfirmIds,
    scenarioId,
    lastStepIndex,
    repaired,
    step,
  ]);

  const nextDisabled =
    safeStep >= lastStepIndex ||
    Boolean(step.requiresConfirm && !authConfirmed) ||
    isStepLocked(safeStep + 1);
  const selectedLayerId: LayerId =
    selectedLayer ?? step.focusLayers[0] ?? 'att';

  return (
    <div className="app">
      <div className="app-top">
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Bluetooth size={22} strokeWidth={2.3} />
              <span className="brand-wave wave-1" />
              <span className="brand-wave wave-2" />
            </div>
            <div className="brand-copy">
              <div className="brand-name">
                AirTrace
                <span className="brand-division">BLE 协议工作台</span>
              </div>
              <div className="brand-tagline">
                连接 · LESC 配对 · 绑定 · 自动回连
              </div>
            </div>
          </div>

          <div className="top-controls">
            <label className="auth-control" title="仅影响「LESC 配对与绑定」场景">
              <span className="control-label">
                LESC 认证
                <em>场景 02</em>
              </span>
              <span className="select-wrap">
                <ShieldCheck size={15} />
                <select
                  value={authMethod}
                  onChange={(event) =>
                    handleAuthMethodChange(event.target.value as AuthMethod)
                  }
                  aria-label="LESC 认证方式"
                >
                  {AUTH_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="select-chevron" />
              </span>
            </label>

            <div className="transport" role="group" aria-label="演示播放控制">
              <button
                type="button"
                className="control-btn"
                onClick={handlePrev}
                disabled={safeStep === 0}
                aria-label="上一步"
                title="上一步"
              >
                <SkipBack size={15} />
                <span>上一步</span>
              </button>
              <button
                type="button"
                className={`control-btn play-toggle ${playing ? 'is-playing' : ''}`}
                onClick={handlePlayToggle}
                aria-label={playing ? '暂停自动播放' : '自动播放'}
                aria-pressed={playing}
                title={playing ? '暂停自动播放' : '自动播放'}
              >
                {playing ? <Pause size={15} /> : <Play size={15} />}
                <span>{playing ? '暂停' : '自动播放'}</span>
              </button>
              <button
                type="button"
                className="control-btn"
                onClick={handleNext}
                disabled={nextDisabled}
                aria-label="下一步"
                title={
                  step.requiresConfirm && !authConfirmed
                    ? '请先完成身份认证'
                    : '下一步'
                }
              >
                <span>下一步</span>
                <SkipForward size={15} />
              </button>
              <button
                type="button"
                className="control-btn reset-btn"
                onClick={handleReset}
                aria-label="重置状态"
                title="重置当前场景"
              >
                <RotateCcw size={15} />
                <span>重置</span>
              </button>
            </div>
          </div>
        </header>

        <nav className="scenario-tabs" aria-label="场景选择">
          {SCENARIOS.map((scenario) => {
            const active = scenario.id === scenarioId;
            return (
              <button
                key={scenario.id}
                type="button"
                className={`scenario-tab ${active ? 'is-active' : ''}`}
                onClick={() => handleSelectScenario(scenario.id)}
                aria-pressed={active}
                title={scenario.precondition}
              >
                <span className="scenario-index">{scenario.index}</span>
                <span className="scenario-copy">
                  <strong>{scenario.title}</strong>
                  <span>{scenario.subtitle}</span>
                </span>
                {active && (
                  <span
                    className="scenario-progress"
                    style={{
                      width: `${((safeStep + 1) / steps.length) * 100}%`,
                    }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <main className="workspace">
        <Stage
          state={effectiveState}
          step={step}
          currentStep={safeStep}
          totalSteps={steps.length}
          selectedLayer={selectedLayerId}
          onSelectLayer={setSelectedLayer}
          replayKey={replayKey}
        />

        <section className="inspector" aria-label="步骤解说与抓包日志">
          <StepBrief
            step={step}
            steps={steps}
            currentStep={safeStep}
            authMethod={authMethod}
            authConfirmed={authConfirmed}
            requiresConfirm={Boolean(step.requiresConfirm)}
            scenarioId={scenarioId}
            repaired={repaired}
            isStepLocked={isStepLocked}
            onSelectStep={(index) => goToStep(index)}
            onReplay={handleReplay}
            onOpenConfirm={() => setModalOpen(true)}
            onRepair={handleRepair}
            onJumpToPairing={handleJumpToPairing}
          />
          <LayerCard layerId={selectedLayerId} />
          <LogStream logs={visibleLogs} />
        </section>
      </main>

      <footer className="page-foot">
        <span className="foot-note">
          <Sparkles size={13} />
          协议参考：Bluetooth Core Specification · Vol 3 Part C / F / H
        </span>
        <span className="foot-scenario">
          当前场景：{scenarioMeta.index} · {scenarioMeta.title}
        </span>
      </footer>

      {modalOpen && step.requiresConfirm && (
        <AuthModal
          key={`${step.id}-${step.requiresConfirm}`}
          method={step.requiresConfirm}
          onClose={() => setModalOpen(false)}
          onConfirm={handleConfirmAuth}
        />
      )}
    </div>
  );
}
