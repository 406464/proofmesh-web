import './StatusId.css';

export interface StatusIdProps {
  /** Member handle shown in the leaderboard. */
  id: string;
  /** true = online, false = offline. */
  online: boolean;
  className?: string;
}

/**
 * Inline online/offline marker for an entity name.
 *
 * Uses two redundant cues: online is green + dashed underline, offline is red
 * without the underline. The title and aria-label carry the text status too,
 * so colour is never the only signal.
 */
export function StatusId({ id, online, className }: StatusIdProps) {
  const status = online ? '在线' : '离线';
  return (
    <span
      className={`status-id ${online ? 'is-online' : 'is-offline'}${className ? ` ${className}` : ''}`}
      data-status={online ? 'online' : 'offline'}
      title={`${id} · ${status}`}
      aria-label={`${id}（${status}）`}
    >
      {id}
    </span>
  );
}
