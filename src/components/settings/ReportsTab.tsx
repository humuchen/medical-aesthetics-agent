import { useCallback, useEffect, useState } from 'react';
import { Button, Input } from 'glisse';
import { Download, FileClock, RefreshCw, Upload } from 'lucide-react';
import { API_PATHS } from '../../constants/api';
import { Select } from '../ui/Select';
import { toast } from '../ui/Toast';
import { SettingRow, TabSection } from './shared';

interface ReportItem {
  name: string;
  size: number;
  modifiedAt: string;
}

const WEEKDAY_OPTIONS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map(
  (d) => ({ value: d, label: d })
);

/** 报告与自动化设置（定时日报/周报、webhook 推送、数据接入） */
export function ReportsTab() {
  const [dailyTime, setDailyTime] = useState('');
  const [weeklyDay, setWeeklyDay] = useState('周一');
  const [weeklyTime, setWeeklyTime] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState<'daily' | 'weekly' | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState('');
  const [syncLogs, setSyncLogs] = useState<
    Array<{
      source: string;
      status: string;
      rows_accepted: number;
      rows_rejected: number;
      started_at: string;
      message: string;
    }>
  >([]);
  const [syncing, setSyncing] = useState<'run' | 'dry' | null>(null);

  const loadReports = useCallback(async () => {
    try {
      const res = await fetch(API_PATHS.reports);
      if (!res.ok) return;
      const data = await res.json();
      setReports(data.reports || []);
    } catch {
      // 列表加载失败不阻塞设置页
    }
  }, []);

  const loadSyncLog = useCallback(async () => {
    try {
      const res = await fetch(`${API_PATHS.syncLog}?limit=10`);
      if (!res.ok) return;
      const data = await res.json();
      setSyncLogs(data.logs || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(API_PATHS.settings);
        if (!res.ok) return;
        const data = await res.json();
        const s: Record<string, string> = data.settings || {};
        setDailyTime(s.report_schedule_daily || '');
        const m = /^(周[一二三四五六日])\s*(\d{1,2}:\d{2})$/.exec(
          s.report_schedule_weekly || ''
        );
        if (m) {
          setWeeklyDay(m[1]);
          setWeeklyTime(m[2]);
        }
        setWebhookUrl(s.report_webhook_url || '');
      } catch {
        // ignore
      }
    })();
    loadReports();
    loadSyncLog();
  }, [loadReports, loadSyncLog]);

  const saveKey = async (key: string, value: string) => {
    const res = await fetch(`${API_PATHS.settings}/${key}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '保存失败');
    }
  };

  const handleSync = async (dryRun: boolean) => {
    setSyncing(dryRun ? 'dry' : 'run');
    try {
      const res = await fetch(API_PATHS.syncRun, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '同步失败');
      const results = data.results || [];
      const lines = results.map(
        (r: { source: string; message: string }) => `${r.source}：${r.message}`
      );
      setIngestResult(lines.join('\n'));
      if (dryRun) toast.success('干跑完成，未写入数据');
      else toast.success('同步完成');
      loadSyncLog();
    } catch (error: any) {
      toast.error(error?.message || '同步失败');
    } finally {
      setSyncing(null);
    }
  };

  const handleSaveSchedule = async () => {
    setSaving(true);
    try {
      await saveKey('report_schedule_daily', dailyTime.trim());
      await saveKey(
        'report_schedule_weekly',
        weeklyTime.trim() ? `${weeklyDay} ${weeklyTime.trim()}` : ''
      );
      await saveKey('report_webhook_url', webhookUrl.trim());
      toast.success('报告设置已保存');
    } catch (error: any) {
      toast.error(error?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerate = async (type: 'daily' | 'weekly') => {
    setGenerating(type);
    try {
      const res = await fetch(API_PATHS.reportsGenerate, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '生成失败');
      toast.success(
        `${type === 'daily' ? '日报' : '周报'}已生成${
          data.pushed ? '并推送到群' : '（未配置 webhook，已保存到 reports/）'
        }`
      );
      loadReports();
    } catch (error: any) {
      toast.error(error?.message || '生成失败');
    } finally {
      setGenerating(null);
    }
  };

  const handleDownload = async (name: string) => {
    try {
      const res = await fetch(
        `${API_PATHS.reports}/${encodeURIComponent(name)}`
      );
      if (!res.ok) throw new Error('下载失败');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('下载失败');
    }
  };

  const handleIngest = async () => {
    setIngesting(true);
    setIngestResult('');
    try {
      const res = await fetch(API_PATHS.dataIngest, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '导入失败');
      const lines: string[] = [];
      (data.moved || []).forEach((m: { file: string; message: string }) =>
        lines.push(`✓ ${m.file}：${m.message}`)
      );
      (data.errors || []).forEach((e: { file: string; message: string }) =>
        lines.push(`✗ ${e.file}：${e.message}`)
      );
      setIngestResult(lines.length ? lines.join('\n') : '没有需要导入的文件');
      if (data.errors?.length) toast.warning('部分文件导入失败，见详情');
      else toast.success('导入完成');
    } catch (error: any) {
      toast.error(error?.message || '导入失败');
    } finally {
      setIngesting(false);
    }
  };

  const formatSize = (size: number) =>
    size > 1024 ? `${(size / 1024).toFixed(1)} KB` : `${size} B`;

  return (
    <div>
      <TabSection
        title="定时报告"
        description="到点自动基于 data/ 业务数据生成经营日报/周报，保存到服务端 reports/ 目录。配置企业微信群机器人 Webhook 后自动推送到群；留空则仅落盘、不外发。"
      >
        <SettingRow title="日报时间" description="每天该时刻自动生成日报，留空关闭">
          <Input
            type="time"
            style={{ width: 120 }}
            value={dailyTime}
            onValueChange={(v) => setDailyTime(v)}
            aria-label="日报生成时间"
          />
        </SettingRow>
        <SettingRow title="周报时间" description="每周该日该时刻自动生成周报，留空关闭">
          <div className="flex items-center gap-2">
            <Select
              items={WEEKDAY_OPTIONS}
              value={weeklyDay}
              onValueChange={(v) => setWeeklyDay(v ?? '周一')}
              size="sm"
              style={{ width: 96 }}
              aria-label="周报星期"
            />
            <Input
              type="time"
              style={{ width: 120 }}
              value={weeklyTime}
              onValueChange={(v) => setWeeklyTime(v)}
              aria-label="周报生成时间"
            />
          </div>
        </SettingRow>
        <SettingRow
          title="企业微信 Webhook"
          description="群机器人地址，留空仅落盘不外发"
        >
          <Input
            style={{ width: 300 }}
            value={webhookUrl}
            onValueChange={(v) => setWebhookUrl(v)}
            placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
            aria-label="企业微信 Webhook 地址"
          />
        </SettingRow>
        <Button onClick={handleSaveSchedule} disabled={saving}>
          {saving ? '保存中…' : '保存报告设置'}
        </Button>
      </TabSection>

      <TabSection
        title="报告列表"
        description="reports/ 目录下的历史报告，可下载 Markdown"
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="glass"
              icon={<FileClock size={14} />}
              disabled={generating !== null}
              onClick={() => handleGenerate('daily')}
            >
              {generating === 'daily' ? '生成中…' : '生成日报'}
            </Button>
            <Button
              variant="glass"
              icon={<FileClock size={14} />}
              disabled={generating !== null}
              onClick={() => handleGenerate('weekly')}
            >
              {generating === 'weekly' ? '生成中…' : '生成周报'}
            </Button>
          </div>
        }
      >
        {reports.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--app-text-muted)' }}>
            暂无报告。点击右上角「生成日报/周报」或等待定时任务触发。
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {reports.map((r) => (
              <div
                key={r.name}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border"
                style={{ borderColor: 'var(--app-border)' }}
              >
                <div className="min-w-0">
                  <div
                    className="text-sm truncate"
                    style={{ color: 'var(--app-text)' }}
                  >
                    {r.name}
                  </div>
                  <div
                    className="text-xs"
                    style={{ color: 'var(--app-text-muted)' }}
                  >
                    {new Date(r.modifiedAt).toLocaleString('zh-CN')} ·{' '}
                    {formatSize(r.size)}
                  </div>
                </div>
                <Button
                  variant="glass"
                  icon={<Download size={14} />}
                  onClick={() => handleDownload(r.name)}
                  aria-label={`下载 ${r.name}`}
                />
              </div>
            ))}
          </div>
        )}
      </TabSection>

      <TabSection
        title="数据接入"
        description="把各系统导出的 CSV 放到工作目录 data/inbox/ 下（文件名包含 members / orders / channels / campaigns），点击导入自动校验必需字段并归位到 data/；同名文件覆盖前自动备份到 data/backup/。"
      >
        <Button
          icon={<Upload size={14} />}
          disabled={ingesting}
          onClick={handleIngest}
        >
          {ingesting ? '导入中…' : '从 data/inbox 导入'}
        </Button>
        {ingestResult && (
          <pre
            className="mt-3 text-xs whitespace-pre-wrap rounded-lg p-3 border"
            style={{
              borderColor: 'var(--app-border)',
              color: 'var(--app-text-muted)'
            }}
          >
            {ingestResult}
          </pre>
        )}
      </TabSection>

      <TabSection
        title="数据同步（阶段 B）"
        description="把各系统的导出文件放到 data/landing/<源>/ 目录（如 data/landing/crm/），触发同步后经过字段归一、枚举校验、质量门禁写入标准表；拒绝行落在 data/rejects/。干跑=只校验不写入。"
      >
        <div className="flex items-center gap-2">
          <Button
            icon={<RefreshCw size={14} />}
            disabled={syncing !== null}
            onClick={() => handleSync(false)}
          >
            {syncing === 'run' ? '同步中…' : '立即同步'}
          </Button>
          <Button
            variant="glass"
            disabled={syncing !== null}
            onClick={() => handleSync(true)}
          >
            {syncing === 'dry' ? '校验中…' : '干跑校验'}
          </Button>
        </div>
        {syncLogs.length === 0 ? (
          <p className="text-xs mt-3" style={{ color: 'var(--app-text-muted)' }}>
            暂无同步记录。
          </p>
        ) : (
          <div className="mt-3 flex flex-col gap-1.5">
            {syncLogs.map((l, i) => (
              <div
                key={i}
                className="text-xs px-2.5 py-1.5 rounded border flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--app-border)' }}
              >
                <span style={{ color: 'var(--app-text)' }}>
                  {new Date(l.started_at).toLocaleString('zh-CN')} · {l.source}
                </span>
                <span
                  style={{
                    color:
                      l.status === 'success'
                        ? '#2ba471'
                        : l.status === 'partial'
                          ? '#ed7b2f'
                          : '#e34d59'
                  }}
                >
                  {l.status} · +{l.rows_accepted}/-{l.rows_rejected}
                </span>
              </div>
            ))}
          </div>
        )}
      </TabSection>
    </div>
  );
}
