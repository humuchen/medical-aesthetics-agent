/**
 * 工具语义色映射（统一色板）
 * ToolCallsCollapse / InlinePermissionCard / PermissionDialog 三处共用，
 * 合并原先并存的 Ant Design / TDesign 两套色板，保证同一工具在
 * 工具调用折叠条、内联权限卡片、权限弹窗中颜色一致。
 */
export const TOOL_COLOR = {
  /** Bash / 删除类：危险红 */
  execute: '#e34d59',
  /** Write / Edit：写入蓝 */
  write: '#0052d9',
  /** Read / WebFetch：读取绿 */
  read: '#2ba471',
  /** ListDir：目录橙 */
  list: '#ed7b2f',
  /** Search / Grep：搜索紫 */
  search: '#8a6be5',
  /** WebSearch：联网蓝 */
  web: '#0594fa',
  /** ImageGen：图片粉 */
  image: '#e8538a',
  /** Task：任务黄 */
  task: '#faad14',
  /** 未知工具 */
  other: '#666666'
} as const;
