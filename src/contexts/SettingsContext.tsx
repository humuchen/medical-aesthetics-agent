import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import type { ReactNode } from 'react';
import { toast } from '../components/ui/Toast';
import { API_PATHS } from '../constants/api';
import { DEFAULT_USER_INFO, FALLBACK_USER_ID } from '../constants/user';

/**
 * 可入库的设置项（与服务端 ALLOWED_SETTING_KEYS 白名单一致）
 */
export type SettingKey =
  | 'theme'
  | 'accentColor'
  | 'fontSize'
  | 'defaultModel'
  | 'defaultAgentId'
  | 'defaultCwd';

export type IdentitySource = 'sso' | 'codebuddy' | 'local';

export interface Identity {
  /** 账户唯一标识（所有配置入库的维度） */
  userId: string;
  name: string;
  avatarColor: string;
  avatarInitial: string;
  source: IdentitySource;
}

/** 身份来源展示文案 */
export const IDENTITY_SOURCE_LABELS: Record<IdentitySource, string> = {
  sso: '单点登录',
  codebuddy: 'CodeBuddy 账户',
  local: '本地账户'
};

interface SettingsContextValue {
  /** 服务端初始配置是否已加载完成 */
  ready: boolean;
  identity: Identity;
  settings: Partial<Record<SettingKey, string>>;
  /**
   * 乐观更新单项设置并立即入库（UPSERT，按登录账户隔离）。
   * 失败时回滚本地状态并提示。
   * `opts.debounceMs`：滑块等高频操作的入库防抖（本地状态仍然即时生效）。
   */
  updateSetting: (
    key: SettingKey,
    value: string,
    opts?: { debounceMs?: number }
  ) => void;
  /** 更新个人资料（写 users 主档），成功后同步本地身份 */
  updateProfile: (updates: { name?: string }) => Promise<boolean>;
  /** 重新拉取当前身份（登录态变化后调用，同步个人主页与侧边栏展示） */
  refreshIdentity: () => Promise<boolean>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

/** 旧版本 localStorage 键映射（仅用于首次迁移导入，之后以服务端为准） */
const LEGACY_STORAGE_KEYS: Record<SettingKey, string> = {
  theme: 'theme',
  accentColor: 'accent-color',
  fontSize: 'fontSize',
  defaultModel: 'defaultModel',
  defaultAgentId: 'defaultAgentId',
  defaultCwd: 'defaultCwd'
};

/** 按账户隔离的离线兜底缓存键（入库成功后写一份，服务不可用时兜底） */
function cacheKey(userId: string, key: SettingKey) {
  return `${userId}:setting:${key}`;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<Identity>({
    userId: FALLBACK_USER_ID,
    name: DEFAULT_USER_INFO.name,
    avatarColor: DEFAULT_USER_INFO.avatarColor,
    avatarInitial: DEFAULT_USER_INFO.name[0],
    source: 'local'
  });
  const [settings, setSettings] = useState<
    Partial<Record<SettingKey, string>>
  >({});
  const [ready, setReady] = useState(false);

  // 最新值引用（供回调内读取，用于失败回滚与缓存写入）
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const identityRef = useRef(identity);
  identityRef.current = identity;

  const debounceTimersRef = useRef<
    Partial<Record<SettingKey, ReturnType<typeof setTimeout>>>
  >({});

  // 启动时并行拉取身份 + 设置；库中无配置时将旧 localStorage 配置一次性迁移入库
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const [meRes, settingsRes] = await Promise.all([
          fetch(API_PATHS.me),
          fetch(API_PATHS.settings)
        ]);
        if (!meRes.ok || !settingsRes.ok) {
          throw new Error('加载配置失败');
        }
        const me = await meRes.json();
        const data = await settingsRes.json();
        if (cancelled) return;

        setIdentity({
          userId: me.userId,
          name: me.name,
          avatarColor: me.avatarColor,
          avatarInitial: me.avatarInitial,
          source: me.source
        });

        let next: Partial<Record<SettingKey, string>> = data.settings || {};

        // 首次迁移：服务端无任何设置且本地存在旧配置 → 逐项推送入库
        if (Object.keys(next).length === 0) {
          const legacyEntries = (Object.keys(LEGACY_STORAGE_KEYS) as SettingKey[])
            .map((key) => {
              const v = localStorage.getItem(LEGACY_STORAGE_KEYS[key]);
              return v !== null ? ([key, v] as [SettingKey, string]) : null;
            })
            .filter((e): e is [SettingKey, string] => e !== null);

          if (legacyEntries.length > 0) {
            console.log('[Settings] 迁移本地旧配置入库:', legacyEntries.map(([k]) => k));
            await Promise.all(
              legacyEntries.map(([key, value]) =>
                fetch(`${API_PATHS.settings}/${key}`, {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ value })
                }).catch(() => null)
              )
            );
            next = Object.fromEntries(legacyEntries);
          }
        }

        if (cancelled) return;
        setSettings(next);
      } catch (error) {
        // 服务不可用时读取按账户隔离的本地缓存，保证界面可用
        console.warn('[Settings] 服务端配置加载失败，使用本地缓存兜底', error);
        const cached: Partial<Record<SettingKey, string>> = {};
        (Object.keys(LEGACY_STORAGE_KEYS) as SettingKey[]).forEach((key) => {
          const v = localStorage.getItem(
            cacheKey(identityRef.current.userId, key)
          );
          if (v !== null) cached[key] = v;
        });
        if (!cancelled) setSettings(cached);
      } finally {
        if (!cancelled) setReady(true);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateSetting = useCallback(
    (key: SettingKey, value: string, opts?: { debounceMs?: number }) => {
      // 乐观更新本地（界面即时生效）
      const prevValue = settingsRef.current[key];
      setSettings((prev) => ({ ...prev, [key]: value }));

      const persist = async () => {
        try {
          const res = await fetch(`${API_PATHS.settings}/${key}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ value })
          });
          if (!res.ok) throw new Error(`保存失败 (${res.status})`);
          // 写入按账户隔离的离线兜底缓存
          localStorage.setItem(
            cacheKey(identityRef.current.userId, key),
            value
          );
        } catch (error) {
          console.error('[Settings] 入库失败，回滚:', error);
          setSettings((prev) => ({ ...prev, [key]: prevValue }));
          toast.error('设置保存失败，已还原');
        }
      };

      const timers = debounceTimersRef.current;
      if (opts?.debounceMs && opts.debounceMs > 0) {
        if (timers[key]) clearTimeout(timers[key]);
        timers[key] = setTimeout(persist, opts.debounceMs);
      } else {
        persist();
      }
    },
    []
  );

  const updateProfile = useCallback(async (updates: { name?: string }) => {
    try {
      const res = await fetch(API_PATHS.profile, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || '保存失败');
        return false;
      }
      if (data.profile) {
        setIdentity((prev) => ({ ...prev, ...data.profile }));
      }
      return true;
    } catch (error: any) {
      toast.error(error?.message || '保存失败');
      return false;
    }
  }, []);

  /** 重新拉取当前身份（登录态变化后调用） */
  const refreshIdentity = useCallback(async () => {
    try {
      const res = await fetch(API_PATHS.me);
      if (!res.ok) return false;
      const me = await res.json();
      setIdentity({
        userId: me.userId,
        name: me.name,
        avatarColor: me.avatarColor,
        avatarInitial: me.avatarInitial,
        source: me.source
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const value = useMemo(
    () => ({
      ready,
      identity,
      settings,
      updateSetting,
      updateProfile,
      refreshIdentity
    }),
    [ready, identity, settings, updateSetting, updateProfile, refreshIdentity]
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

/** 配置中心：身份 + 设置读写（所有设置类配置的统一入口） */
export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings 必须在 SettingsProvider 内使用');
  }
  return ctx;
}
