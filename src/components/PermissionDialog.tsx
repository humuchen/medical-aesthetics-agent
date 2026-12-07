import { Button, Dialog } from 'glisse';
import {
  TerminalIcon,
  FileIcon,
  FolderOpenIcon,
  SearchIcon,
  Code1Icon,
  EditIcon,
  DeleteIcon,
} from '../utils/icons';
import { Tag } from './ui/Tag';
import { PermissionRequest } from '../types';
import { TOOL_COLOR } from '../constants/toolVisuals';

interface PermissionDialogProps {
  visible: boolean;
  request: PermissionRequest | null;
  onAllow: () => void;
  onDeny: () => void;
}

const TOOL_CONFIG: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  Bash: { icon: <TerminalIcon />, color: TOOL_COLOR.execute, label: '执行命令' },
  Write: { icon: <EditIcon />, color: TOOL_COLOR.write, label: '写入文件' },
  Edit: { icon: <EditIcon />, color: TOOL_COLOR.write, label: '编辑文件' },
  Read: { icon: <FileIcon />, color: TOOL_COLOR.read, label: '读取文件' },
  ListDir: { icon: <FolderOpenIcon />, color: TOOL_COLOR.list, label: '列出目录' },
  Search: { icon: <SearchIcon />, color: TOOL_COLOR.search, label: '搜索' },
  Grep: { icon: <SearchIcon />, color: TOOL_COLOR.search, label: '文本搜索' },
  Delete: { icon: <DeleteIcon />, color: TOOL_COLOR.execute, label: '删除文件' },
};

const getToolConfig = (toolName: string) =>
  TOOL_CONFIG[toolName] || {
    icon: <Code1Icon />,
    color: TOOL_COLOR.other,
    label: toolName,
  };

const formatToolInput = (toolName: string, input: Record<string, unknown>) => {
  const items: Array<{ label: string; content: string }> = [];

  if (toolName === 'Bash' && input.command) {
    items.push({ label: '命令', content: String(input.command) });
  } else if ((toolName === 'Write' || toolName === 'Edit') && input.filePath) {
    items.push({ label: '文件路径', content: String(input.filePath) });
    if (input.content) {
      const content = String(input.content);
      items.push({
        label: '内容预览',
        content: content.length > 200 ? `${content.slice(0, 200)}...` : content,
      });
    }
  } else if (toolName === 'Read' && input.filePath) {
    items.push({ label: '文件路径', content: String(input.filePath) });
  } else if (toolName === 'ListDir' && input.path) {
    items.push({ label: '目录路径', content: String(input.path) });
  } else if ((toolName === 'Search' || toolName === 'Grep') && input.pattern) {
    items.push({ label: '搜索模式', content: String(input.pattern) });
    if (input.path) items.push({ label: '搜索路径', content: String(input.path) });
  } else {
    Object.entries(input).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        const strValue = typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
        items.push({
          label: key,
          content: strValue.length > 200 ? `${strValue.slice(0, 200)}...` : strValue,
        });
      }
    });
  }

  return items;
};

export function PermissionDialog({ visible, request, onAllow, onDeny }: PermissionDialogProps) {
  if (!request) return null;

  const toolConfig = getToolConfig(request.toolName);
  const inputItems = formatToolInput(request.toolName, request.input);

  return (
    <Dialog
      open={visible}
      title={
        <div className="flex items-center gap-2">
          <span style={{ color: toolConfig.color }}>{toolConfig.icon}</span>
          <span>权限确认</span>
        </div>
      }
      actions={
        <div className="flex justify-end gap-2">
          <Button onClick={onDeny}>拒绝</Button>
          <Button variant="filled" onClick={onAllow}>
            允许
          </Button>
        </div>
      }
      onOpenChange={(open) => {
        if (!open) onDeny();
      }}
      style={{ width: 520 }}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <span style={{ color: 'var(--app-text-muted)' }}>工具：</span>
          <Tag theme="primary" variant="light" icon={toolConfig.icon}>
            {toolConfig.label}
          </Tag>
          <Tag variant="outline" size="small">
            {request.toolName}
          </Tag>
        </div>

        <div className="rounded-lg p-4" style={{ backgroundColor: 'var(--app-component)' }}>
          {request.toolName === 'Bash' && request.input.command ? (
            <div>
              <div
                className="text-xs mb-2 font-medium"
                style={{ color: 'var(--app-text-muted)' }}
              >
                将要执行的命令：
              </div>
              <pre
                className="font-mono text-sm p-3 rounded overflow-x-auto whitespace-pre-wrap break-all"
                style={{
                  backgroundColor: 'var(--app-bg)',
                  color: 'var(--app-text)',
                  maxHeight: '200px',
                }}
              >
                {String(request.input.command)}
              </pre>
            </div>
          ) : inputItems.length > 0 ? (
            <dl className="space-y-2">
              {inputItems.map((item, index) => (
                <div key={index} className="flex gap-3 text-sm">
                  <dt
                    className="w-24 flex-shrink-0"
                    style={{ color: 'var(--app-text-muted)' }}
                  >
                    {item.label}
                  </dt>
                  <dd className="flex-1 min-w-0 break-all" style={{ color: 'var(--app-text)' }}>
                    {item.content}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="text-sm" style={{ color: 'var(--app-text-placeholder)' }}>
              无参数
            </div>
          )}
        </div>

        {request.toolName === 'Bash' && (
          <div
            className="flex items-start gap-2 text-sm p-3 rounded-lg"
            style={{
              backgroundColor:
                'color-mix(in srgb, var(--app-danger) 10%, transparent)',
              color: 'var(--app-danger)',
            }}
          >
            <span className="flex-shrink-0">⚠️</span>
            <span>此操作将在您的系统上执行命令，请确认命令内容安全可信。</span>
          </div>
        )}
        {(request.toolName === 'Write' ||
          request.toolName === 'Edit' ||
          request.toolName === 'Delete') && (
          <div
            className="flex items-start gap-2 text-sm p-3 rounded-lg"
            style={{
              backgroundColor:
                'color-mix(in srgb, var(--app-accent) 10%, transparent)',
              color: 'var(--app-accent)',
            }}
          >
            <span className="flex-shrink-0">📝</span>
            <span>此操作将修改您的文件系统，请确认操作正确。</span>
          </div>
        )}
      </div>
    </Dialog>
  );
}
