import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { NUMERIC_CODE, PASSKEY_CODE } from '../data/constants';

interface AuthModalProps {
  method: 'numeric' | 'passkey';
  onClose: () => void;
  onConfirm: () => void;
}

function CodeTiles({ code, tone }: { code: string; tone: 'central' | 'peripheral' }) {
  return (
    <div className={`code-tiles tone-${tone}`} aria-label={`6 位数字 ${code}`}>
      {code.split('').map((digit, index) => (
        <span className="code-tile" key={`${digit}-${index}`}>
          {digit}
        </span>
      ))}
    </div>
  );
}

export default function AuthModal({ method, onClose, onConfirm }: AuthModalProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [passkeyInput, setPasskeyInput] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const previousActive = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      if (method === 'numeric') {
        confirmRef.current?.focus();
      } else {
        inputRef.current?.focus();
      }
    }, 80);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !cardRef.current) return;
      const focusables = Array.from(
        cardRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousActive?.focus?.();
    };
  }, [method]);

  const handlePasskeyChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6);
    setPasskeyInput(digits);
    if (error) setError('');
  };

  const handlePasskeySubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (passkeyInput === PASSKEY_CODE) {
      onConfirm();
    } else {
      setError('数字不匹配，请核对 Peripheral 屏幕上的 6 位 Passkey 后重试。');
      inputRef.current?.focus();
    }
  };

  const modal = (
    <div className="modal-backdrop" role="presentation">
      <div
        className={`auth-modal auth-${method}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        ref={cardRef}
      >
        <div className="modal-top">
          <span className="modal-badge">
            <ShieldCheck size={15} />
            LESC 身份认证
          </span>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="稍后确认"
            title="稍后确认"
          >
            <X size={18} />
          </button>
        </div>

        <h2 id="auth-modal-title">
          {method === 'numeric' ? '两端数字一致吗？' : '输入外设显示的 Passkey'}
        </h2>
        <p className="modal-sub">
          {method === 'numeric'
            ? '两端各自用 DHKey 与随机数算出同一个 6 位比对码，比对码不经过空口。请确认两台设备的屏幕显示一致。'
            : 'Peripheral 在自己的屏幕上显示 6 位 Passkey，由用户在 Central 输入。Passkey 不会在空中传输。'}
        </p>

        {method === 'numeric' ? (
          <>
            <div className="compare-grid">
              <div className="compare-side central">
                <div className="compare-device">
                  <span className="compare-avatar">
                    <Smartphone size={19} />
                  </span>
                  <div>
                    <span className="compare-role">Central · 手机</span>
                    <strong>Phone</strong>
                  </div>
                </div>
                <CodeTiles code={NUMERIC_CODE} tone="central" />
                <div className="compare-caption">由 DHKey 与随机数本地计算</div>
              </div>

              <div className="compare-bridge" aria-hidden="true">
                <span className="bridge-line" />
                <span className="bridge-check">
                  <Check size={18} strokeWidth={3} />
                </span>
                <span className="bridge-label">数字一致</span>
              </div>

              <div className="compare-side peripheral">
                <div className="compare-device">
                  <span className="compare-avatar">
                    <LockKeyhole size={19} />
                  </span>
                  <div>
                    <span className="compare-role">Peripheral · 智能门锁</span>
                    <strong>Lock_01</strong>
                  </div>
                </div>
                <CodeTiles code={NUMERIC_CODE} tone="peripheral" />
                <div className="compare-caption">与 Central 独立算出相同结果</div>
              </div>
            </div>

            <div className="modal-note">
              <ShieldCheck size={15} />
              <span>
                若存在中间人分别冒充两端，双方看到的数字几乎必然不同。确认一致后即可完成 MITM
                认证并进入链路加密。
              </span>
            </div>

            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={onClose}>
                稍后确认
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={onConfirm}
                ref={confirmRef}
              >
                <ShieldCheck size={16} />
                确认匹配
              </button>
            </div>
          </>
        ) : (
          <form className="passkey-form" onSubmit={handlePasskeySubmit}>
            <div className="compare-grid passkey-grid">
              <div className="compare-side peripheral">
                <div className="compare-device">
                  <span className="compare-avatar">
                    <LockKeyhole size={19} />
                  </span>
                  <div>
                    <span className="compare-role">Peripheral · 智能门锁</span>
                    <strong>屏幕显示 Passkey</strong>
                  </div>
                </div>
                <CodeTiles code={PASSKEY_CODE} tone="peripheral" />
                <div className="compare-caption">只有看向设备屏幕的人才知道这 6 位数字</div>
              </div>

              <div className="compare-bridge passkey-bridge" aria-hidden="true">
                <span className="bridge-line" />
                <span className="bridge-check">
                  <ArrowRight size={18} strokeWidth={2.5} />
                </span>
                <span className="bridge-label">人工输入</span>
              </div>

              <div className="compare-side central passkey-central">
                <div className="compare-device">
                  <span className="compare-avatar">
                    <Smartphone size={19} />
                  </span>
                  <div>
                    <span className="compare-role">Central · 手机键盘</span>
                    <strong>输入 Passkey</strong>
                  </div>
                </div>
                <label className="passkey-field">
                  <span className="sr-only">输入 6 位 Passkey</span>
                  <span className="passkey-input-wrap">
                    <KeyRound size={18} />
                    <input
                      ref={inputRef}
                      className="passkey-input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      autoComplete="one-time-code"
                      placeholder="••••••"
                      value={passkeyInput}
                      onChange={(event) => handlePasskeyChange(event.target.value)}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? 'passkey-error' : undefined}
                    />
                  </span>
                </label>
                <div className={`compare-caption ${error ? 'is-error' : ''}`} id={error ? 'passkey-error' : undefined}>
                  {error || '演示值已显示在左侧门锁屏幕上'}
                </div>
              </div>
            </div>

            <div className="modal-note">
              <KeyRound size={15} />
              <span>
                Passkey Entry 通过用户输入建立 MITM 防护；确认后 SMP
                将完成认证并进入链路加密。
              </span>
            </div>

            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={onClose}>
                稍后输入
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={passkeyInput.length !== 6}
              >
                <ShieldCheck size={16} />
                确认并继续
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
