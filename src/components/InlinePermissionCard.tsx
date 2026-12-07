import { Button } from 'glisse';
import {
  TerminalIcon,
  FileIcon,
  FolderOpenIcon,
  SearchIcon,
  Code1Icon,
  EditIcon,
  DeleteIcon,
} from '../utils/icons';
import { PermissionRequest } from '../types';
import { TOOL_COLOR } from '../constants/toolVisuals';

interface InlinePermissionCardProps {
  request: PermissionRequest;
  onAllow: () => void;
  onDeny: () => void;
}

// 工具名称到图标和颜色的映射（颜色取自统一语义色板）
const TOOL_CONFIG: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  'Bash': { icon: <TerminalIcon />, color: TOOL_COLOR.execute, label: '执行命令' },
  'Write': { icon: <EditIcon />, color: TOOL_COLOR.write, label: '写入文件' },
  'Edit': { icon: <EditIcon />, color: TOOL_COLOR.write, label: '编辑文件' },
  'Read': { icon: <FileIcon />, color: TOOL_COLOR.read, label: '读取文件' },
  'ReadFile': { icon: <FileIcon />, color: TOOL_COLOR.read, label: '读取文件' },
  'ListDir': { icon: <FolderOpenIcon />, color: TOOL_COLOR.list, label: '列出目录' },
  'Search': { icon: <SearchIcon />, color: TOOL_COLOR.search, label: '搜索' },
  'Grep': { icon: <SearchIcon />, color: TOOL_COLOR.search, label: '文本搜索' },
  'Delete': { icon: <DeleteIcon />, color: TOOL_COLOR.execute, label: '删除文件' },
  'DeleteFile': { icon: <DeleteIcon />, color: TOOL_COLOR.execute, label: '删除文件' },
};

// 获取工具配置
const getToolConfig = (toolName: string) => {
  return TOOL_CONFIG[toolName] || {
    icon: <Code1Icon />,
    color: TOOL_COLOR.other,
    label: toolName
  };
};

// 获取文件路径或主要信息
const getMainInfo = (toolName: string, input: Record<string, unknown>): string => {
  if (toolName === 'Bash' && input.command) {
    const cmd = String(input.command);
    return cmd.length > 60 ? cmd.slice(0, 60) + '...' : cmd;
  }
  if (input.filePath) {
    return String(input.filePath);
  }
  if (input.path) {
    return String(input.path);
  }
  if (input.target_file) {
    return String(input.target_file);
  }
  // 返回第一个有意义的参数值
  for (const [, value] of Object.entries(input)) {
    if (value && typeof value === 'string') {
      return value.length > 60 ? value.slice(0, 60) + '...' : value;
    }
  }
  return '';
};

export function InlinePermissionCard({ request, onAllow, onDeny }: InlinePermissionCardProps) {
  const toolConfig = getToolConfig(request.toolName);
  const mainInfo = getMainInfo(request.toolName, request.input);
  const isDangerous = request.toolName === 'Bash' || request.toolName === 'Delete' || request.toolName === 'DeleteFile';
  
  return (
    <div className="animate-fade-in flex items-center gap-3 flex-wrap py-2">
      {/* 工具图标和标签 */}
      <div 
        className="flex items-center gap-2 px-3 py-1.5 rounded-full"
        style={{ 
          backgroundColor: `${toolConfig.color}15`,
          color: toolConfig.color
        }}
      >
        <span className="flex items-center text-base">{toolConfig.icon}</span>
        <span className="text-sm font-medium">{toolConfig.label}</span>
      </div>
      
      {/* 文件路径/命令 */}
      {mainInfo && (
        <code 
          className="text-sm px-2.5 py-1 rounded-md font-mono truncate max-w-[400px]"
          style={{ 
            backgroundColor: 'var(--app-component)',
            color: 'var(--app-text)'
          }}
          title={mainInfo}
        >
          {mainInfo}
        </code>
      )}
      
      {/* 危险操作警告标记 */}
      {isDangerous && (
        <span
          className="text-xs px-2 py-0.5 rounded"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--app-danger) 10%, transparent)',
            color: 'var(--app-danger)'
          }}
        >
          ⚠️ 危险操作
        </span>
      )}
      
      {/* 操作按钮 */}
      <div className="flex items-center gap-2 ml-auto">
        <Button
          size="sm"
          variant="glass"
          destructive
          className="glisse-text-button"
          onClick={onDeny}
          style={{ fontWeight: 500 }}
        >
          拒绝
        </Button>
        <Button
          size="sm"
          variant="filled"
          tint="var(--app-success)"
          onClick={onAllow}
          style={{ fontWeight: 500 }}
        >
          允许
        </Button>
      </div>
    </div>
  );
}
