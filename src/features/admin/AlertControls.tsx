import { useState } from 'react';
import type { AdminAlerts, AlertUpdate } from '@/api/types';
import { formatDateTime } from '@/core/format';
import { AdminPreview, useAdminConfirm } from './AdminPreview';
import { pointsEnabled } from './AlertSources';

interface Draft { revision: number; low: string; recover: string }

type Destination = NonNullable<AdminAlerts['qq_target']>;
export const destinations: Record<Destination, string> = {
  private: 'QQ 私聊', group: 'QQ 群', relay: '桌面端投递', unset: 'QQ 未配置', invalid: 'QQ 配置异常',
};
const officialLabels: Record<Destination, string> = {
  private: '私聊', group: '群聊', relay: '桌面端投递', unset: '未绑定', invalid: '配置异常',
};

export function destinationLabel(data: AdminAlerts) {
  if (data.relay_preview) return '桌面模拟';
  if (data.mode === 'preview') return '本地预览';
  if (data.provider === 'qq_official') {
    const target = data.qq_target ?? (data.relay_age_s !== undefined ? 'relay' : undefined);
    return 'QQ 官方机器人 · ' + (target ? officialLabels[target] : '目标未知');
  }
  if (data.qq_target) return destinations[data.qq_target];
  return data.relay_age_s !== undefined ? '由桌面端投递' : 'QQ';
}

export function validThresholds(low: number, recover: number) {
  return Number.isInteger(low) && Number.isInteger(recover) && 1 <= low && low < recover && recover <= 100;
}

export function AlertControls({ data, disabled, onSave }: {
  data: AdminAlerts;
  disabled: boolean;
  onSave: (change: AlertUpdate) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const { revision, low_pct, recover_pct, muted_until, now } = data;
  const muted = muted_until > now;
  const fields = draft ?? { revision, low: String(low_pct), recover: String(recover_pct) };
  const low = Number(fields.low);
  const recover = Number(fields.recover);
  const valid = validThresholds(low, recover);
  const conflict = draft !== null && draft.revision !== revision;
  const points = pointsEnabled(data);
  const canSave = points && !disabled && !conflict && valid && (low !== low_pct || recover !== recover_pct);

  const { review } = useAdminConfirm(JSON.stringify([revision, fields, disabled, data.mode, points]));
  // New messages change the queue while muted without changing the settings revision.
  const { review: reviewQueue } = useAdminConfirm(JSON.stringify([
    revision, disabled, muted, data.mode, data.provider, data.qq_target, data.pending, data.delivery_paused,
    data.relay_age_s !== undefined, data.relay_preview, data.email?.pending, data.email?.uncertain, data.email?.retrying,
  ]));
  async function save() {
    if (!canSave || !await review({
      title: '调整奖池水位阈值',
      body: <AdminPreview rows={[['低水位', low_pct + '% → ' + low + '%'], ['恢复水位', recover_pct + '% → ' + recover + '%']]}>
        将应用到所有积分池，下一次采样生效。不会更改奖池余额。
      </AdminPreview>,
      confirmLabel: '确认保存',
    })) return;
    if (await onSave({ revision, action: 'thresholds', low_pct: low, recover_pct: recover })) setDraft(null);
  }

  async function mute(minutes: 0 | 15 | 60) {
    const destination = destinationLabel(data) + (data.email ? ' 和邮件' : '');
    const pending = data.email ? `QQ ${data.pending} 条，邮件 ${data.email.pending} 封` : data.pending + ' 条';
    const detail = data.mode === 'preview' ? ' · 不外发' : '';
    if (disabled || !await reviewQueue({
      title: minutes ? '暂停告警通知' : '恢复告警通知',
      body: <AdminPreview rows={[
        ['通知操作', minutes ? '暂停 ' + minutes + ' 分钟' : '恢复发送'],
        ['通知方式', destination + detail], ['当前待发', pending],
      ]}>
        {minutes ? '暂停期间继续采集和排队，已发出的请求无法撤回。' :
          '仅解除定时静音。待核对的通知仍需运维确认。' + (data.delivery_paused ? 'QQ 自动发送仍暂停。' : '')}
      </AdminPreview>,
      confirmLabel: minutes ? '确认暂停' : '确认恢复',
    })) return;
    await onSave({ revision, action: 'mute', minutes });
  }

  return (
    <div className="alert-settings">
      {points && <section className="card stack" aria-label="奖池水位">
        <h2>奖池水位</h2>
        <p className="hint">按目标余额的百分比设置。连续两次低于低水位时预警，连续两次达到恢复水位后解除。余额非正时立即告警。</p>
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <div className="alert-fields">
            {(['low', 'recover'] as const).map((field) => (
              <label key={field} className="field">
                <span className="field-label">{field === 'low' ? '低水位（%）' : '恢复水位（%）'}</span>
                <input className="input" type="number" required min={1} max={100} step={1}
                  value={fields[field]} aria-invalid={!valid} disabled={disabled}
                  onChange={(event) => setDraft({ ...fields, [field]: event.target.value })} />
              </label>
            ))}
          </div>
          {!valid && <p role="alert" className="field-error">请填写 1 到 100 的整数，低水位必须小于恢复水位。</p>}
          {conflict && <p role="alert" className="notice">设置已更新，当前低水位 {low_pct}%，恢复水位 {recover_pct}%。草稿已保留，请核对后继续。</p>}
          <div className="actions">
            <button type="submit" className="button button-primary button-small" disabled={!canSave}>保存阈值</button>
            {conflict && <button type="button" className="button button-small" disabled={disabled}
              onClick={() => setDraft({ ...fields, revision })}>基于新版本继续编辑</button>}
            {draft && <button type="button" className="button button-small button-quiet" disabled={disabled}
              onClick={() => setDraft(null)}>放弃草稿</button>}
          </div>
        </form>
      </section>}
      <section className="card stack" aria-label="通知控制">
        <h2>通知控制</h2>
        <p>{muted ? '已暂停至 ' + formatDateTime(muted_until) : '未设置定时静音'}</p>
        <p className="hint">{data.email ? '每次触发、升级和恢复都分别排入 QQ 和邮件队列。定时静音同时暂停两边的投递。' :
          '暂停只影响通知投递。'}采集继续，恢复后按顺序处理积压通知。</p>
        <div className="actions">
          {muted ? <button className="button button-small" disabled={disabled} onClick={() => void mute(0)}>恢复通知</button> : (
            <>
              <button className="button button-small" disabled={disabled} onClick={() => void mute(15)}>暂停 15 分钟</button>
              <button className="button button-small" disabled={disabled} onClick={() => void mute(60)}>暂停 1 小时</button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
