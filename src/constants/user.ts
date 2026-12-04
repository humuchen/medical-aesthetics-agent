/**
 * 账户兜底常量
 * 真实身份由服务端 /api/me 解析（SSO / CodeBuddy CLI / 本地降级），
 * 此文件仅作为身份加载完成前的展示兜底。
 */

/** 本地降级账户 ID（与服务端 FALLBACK_USER_ID 保持一致） */
export const FALLBACK_USER_ID = 'user-local-001';

/** 身份加载前的默认资料 */
export const DEFAULT_USER_INFO = {
  name: '医美运营',
  avatarColor: '#e8538a',
} as const;
