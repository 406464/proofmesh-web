export function verificationLabel(status: string): string {
  // The v4 Host also returns unverified when no verification job exists.
  if (status === 'unverified') return '未获可信确认';
  if (status === 'verified') return '可信验证通过';
  if (status === 'completed') return '验证作业已完成，可信结论未知';
  if (status === 'pending') return '可信验证待处理';
  if (status === 'infra_fault') return '验证基础设施故障';
  if (status === 'exhausted') return '验证次数已用尽';
  return status || '验证状态未知';
}
