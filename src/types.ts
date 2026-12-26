export type Side = 'central' | 'peripheral';

export type LayerId = 'gap' | 'gatt' | 'smp' | 'att' | 'l2cap' | 'nvs';

export type ProtocolTag = 'GAP' | 'ATT' | 'SMP' | 'NVS' | 'LINK' | 'APP';

export type AuthMethod = 'numeric' | 'passkey' | 'justworks';

export type ScenarioId = 'connection' | 'pairing' | 'reconnect' | 'mismatch';

export type LogTone = 'info' | 'ok' | 'warn' | 'error' | 'key';

export interface KeyStore {
  ltk: string | null;
  irk: string | null;
}

export interface BleState {
  connected: boolean;
  encrypted: boolean;
  bonded: boolean;
  securityLevel: 1 | 2 | 3 | 4;
  authenticated: boolean;
  centralKeys: KeyStore;
  peripheralKeys: KeyStore;
  scanning: boolean;
  advertising: boolean;
  rpa: string | null;
  rpaResolved: boolean;
  attDenied: boolean;
  derived: boolean;
  mismatch: boolean;
  peripheralStaleBond: boolean;
  readSuccess: boolean;
  pendingRead: boolean;
  lastRead: string | null;
}

export interface Packet {
  id: string;
  from: Side;
  to: Side;
  fromLayer: LayerId;
  toLayer: LayerId;
  label: string;
  protocol: ProtocolTag;
  encrypted?: boolean;
  error?: boolean;
  key?: boolean;
  broadcast?: boolean;
  startAt: number;
  duration: number;
  detail: string;
}

export interface LogEntry {
  id: string;
  at: number;
  timestamp: string;
  tag: ProtocolTag;
  side?: Side | 'both';
  text: string;
  tone?: LogTone;
}

export interface Step {
  id: string;
  index: number;
  title: string;
  summary: string;
  detail: string[];
  insight?: { title: string; text: string };
  facts?: string[];
  focusLayers: LayerId[];
  state: BleState;
  packets: Packet[];
  logs: LogEntry[];
  confirmLogs: LogEntry[];
  requiresConfirm?: 'numeric' | 'passkey';
  airNote?: string;
  duration: number;
  repairLog?: LogEntry;
}

export interface ScenarioMeta {
  id: ScenarioId;
  index: string;
  title: string;
  subtitle: string;
  precondition: string;
}

export interface LayerInfo {
  id: LayerId;
  name: string;
  shortName: string;
  role: string;
  summary: string;
  duties: string[];
  note: string;
}
