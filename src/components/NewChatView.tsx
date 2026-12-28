import { useState } from 'react';
import { APP_CONFIG } from '../config';
import { Model, PermissionMode } from '../types';
import { Composer } from './Composer';

interface NewChatViewProps {
  models: Model[];
  selectedModel: string;
  inputValue: string;
  isLoading: boolean;
  permissionMode: PermissionMode;
  onInputChange: (value: string) => void;
  onSend: (message: string) => void;
  onStop: () => void;
  onModelChange: (modelId: string) => void;
  onPermissionModeChange: (mode: PermissionMode) => void;
  onOpenAddModel: () => void;
}

/** 医美运营常用能力入口（顶部芯片 + 示例问题） */
const CAPABILITY_CHIPS: { label: string; title: string; prompt: string }[] = [
  {
    label: '咨询师分析',
    title: '三位咨询师的业绩对比与排班建议',
    prompt: '对比各咨询师的成交单数、客单价与品类结构，给出排班与业绩提升建议'
  },
  {
    label: '活动复盘',
    title: '最近活动的 ROI 与增量效果复盘',
    prompt: '结合 data/campaigns.csv 的活动登记，复盘最近一期活动的 ROI 与增量效果，给出下期优化建议'
  },
  {
    label: '门店对比',
    title: '各门店经营对比与爬坡诊断',
    prompt: '对比各门店的营收、客单价与复购率，识别新店爬坡阶段与老店增长空间'
  },
  {
    label: '转化漏斗',
    title: '从曝光到复购的转化漏斗诊断',
    prompt: '梳理从曝光到复购的转化漏斗，定位流失最严重的环节并给优化建议'
  },
  {
    label: '经营复盘',
    title: '本月营收、项目结构与毛利复盘',
    prompt: '整合本月营收、项目结构与毛利，找出利润贡献最高的项目组合'
  },
  {
    label: '客户分层',
    title: '基于会员消费数据的客户分层与唤醒策略',
    prompt:
      '基于会员消费数据做客户分层（新客/沉睡/高价值），并给出唤醒与复购策略'
  },
  {
    label: '获客分析',
    title: '分析上月各渠道获客成本与 ROI',
    prompt: '帮我分析上月各渠道获客成本（CAC）和 ROI，找出最该加投和该砍的渠道'
  },
  {
    label: '活动策划',
    title: '策划一场提升复购率的私域活动',
    prompt: '结合当前会员结构，策划一场提升复购率的私域活动方案'
  },
  {
    label: '知识库问答',
    title: '解读到店率、升单率、复购率的口径',
    prompt: '读取知识库中的指标字典，解释到店率、升单率、复购率的口径与公式'
  }
];

/**
 * 新对话欢迎页
 * 标题 + 能力芯片 + 输入卡片 + 示例问题
 */
export function NewChatView({
  models,
  selectedModel,
  inputValue,
  isLoading,
  permissionMode,
  onInputChange,
  onSend,
  onStop,
  onModelChange,
  onPermissionModeChange,
  onOpenAddModel
}: NewChatViewProps) {
  // 悬停示例问题时，预览到输入框中的详细描述
  const [previewPrompt, setPreviewPrompt] = useState('');

  return (
    <div className="min-h-full flex flex-col items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-5xl">
        {/* 标题 */}
        <h1
          className="text-center text-[26px] sm:text-[32px] font-semibold mb-6 sm:mb-8"
          style={{ color: 'var(--app-text)' }}
        >
          {APP_CONFIG.name}，我帮你
        </h1>

        {/* 能力芯片 */}
        {/* <div className="flex flex-wrap justify-center gap-2 mb-6">
          {CAPABILITY_CHIPS.map((chip) => (
            <button
              key={chip.label}
              className="cap-chip"
              onClick={() => onSend(chip.prompt)}
              title={chip.prompt}
            >
              {chip.label}
            </button>
          ))}
        </div> */}

        {/* 输入卡片 */}
        <Composer
          variant="hero"
          placeholder={previewPrompt || '今天帮你做些什么？'}
          autoFocus
          inputValue={inputValue}
          onInputChange={onInputChange}
          onSend={onSend}
          onStop={onStop}
          isLoading={isLoading}
          models={models}
          selectedModel={selectedModel}
          onModelChange={onModelChange}
          permissionMode={permissionMode}
          onPermissionModeChange={onPermissionModeChange}
          onOpenAddModel={onOpenAddModel}
        />

        {/* 示例问题：默认只显示标题，悬停在输入框预览详细描述，点击填入输入框；输入框有内容后隐藏 */}
        {inputValue.trim() === '' && (
          <div className="mt-8">
            <div className="flex flex-col items-start gap-2.5 max-w-xl">
              {CAPABILITY_CHIPS.slice(0, 7).map((chip) => (
                <button
                  key={chip.label}
                  className="example-pill"
                  onMouseEnter={() => setPreviewPrompt(chip.prompt)}
                  onMouseLeave={() => setPreviewPrompt('')}
                  onClick={() => {
                    setPreviewPrompt('');
                    onInputChange(chip.prompt);
                  }}
                >
                  <span className="truncate">{chip.title}</span>
                  <span
                    className="text-xs flex-shrink-0"
                    style={{ color: 'var(--app-text-placeholder)' }}
                  >
                    ↗
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
