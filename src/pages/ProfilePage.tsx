/* Contributor Profile page (`/profile` and `/contributors/:memberId`) (#347 / #348).
 *
 * Security & privacy contract:
 * - Anonymous/unauthorized visitors never read member profiles or rankings.
 * - Non-public profiles return a clean private state without leaking hidden fields.
 * - Owner can edit display name, bio, visibility (private by default), featured
 *   achievements, preview visitor view, copy share URL, and export standalone
 *   offline HTML at any time (even while private).
 * - Syncs with `/api/me/profile` and `/api/profiles/:id` only when the Host
 *   advertises the `profiles` capability; otherwise persists locally per Host.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, errorMessage } from '@/api/client';
import { hasMemberPointsCapability, hasProfilesCapability } from '@/api/config';
import { commands, paths, reads } from '@/api/endpoints';
import type {
  AccountPointsDetails,
  ContributorProfileSettings,
  GithubAccount,
  Leaderboard,
  PublicContributorProfile,
} from '@/api/types';
import { useToast } from '@/components/ui';
import { withBase } from '@/core/base';
import { useQuery } from '@/core/hooks';
import {
  applyVisitorVisibility,
  buildOwnerProfileView,
  buildPublicProfileView,
  customizationFromServer,
  featuredNodesPayload,
  readLocalProfile,
  writeLocalProfile,
  type ProfileCustomization,
} from '@/core/profile';
import { downloadOfflineProfileHtml } from '@/core/profileExport';
import { githubBindingState, useSession } from '@/core/session';
import { ProfileEditor } from '@/features/profile/ProfileEditor';
import { ProfileView } from '@/features/profile/ProfileView';
import '@/styles/profile.css';

export function ProfilePage() {
  const { memberId: routeMemberId } = useParams<{ memberId?: string }>();
  const {
    bootstrap,
    bootstrapReady,
    connected,
    authEpoch,
    client,
    token,
    roles,
    memberId: selfMemberId,
    canOpenWorkbench,
  } = useSession();
  const toast = useToast();

  const targetId = routeMemberId?.trim() || selfMemberId || null;
  const isOwner = Boolean(
    connected &&
      selfMemberId &&
      (!routeMemberId || routeMemberId.trim().toLowerCase() === selfMemberId.toLowerCase()),
  );
  const hasServerProfiles = hasProfilesCapability(bootstrap);
  const hasPointsDetail = hasMemberPointsCapability(bootstrap);
  const githubUnbound = githubBindingState(bootstrap) === 'unbound';

  const [localDraft, setLocalDraft] = useState<ProfileCustomization>(() =>
    readLocalProfile(isOwner ? selfMemberId : null),
  );
  const [saving, setSaving] = useState(false);
  const [visitorPreview, setVisitorPreview] = useState(false);

  useEffect(() => {
    setLocalDraft(readLocalProfile(isOwner ? selfMemberId : null));
    setVisitorPreview(false);
  }, [isOwner, selfMemberId, authEpoch]);

  useEffect(() => {
    const label = isOwner ? '个人主页' : targetId ? `${targetId} · 贡献者主页` : '个人主页';
    document.title = `${label} · ProofMesh`;
  }, [isOwner, targetId]);

  // Owner data sources (all real existing Host APIs; profile server sync is strictly opt-in).
  const githubAccountEnabled =
    isOwner && bootstrapReady && bootstrap.github_enabled && !token && githubBindingState(bootstrap) !== 'anonymous';
  const accountQuery = useQuery<GithubAccount>({
    key: githubAccountEnabled ? `profile-github-account:${authEpoch}` : null,
    fetcher: (signal) => commands.githubAccount(client, signal),
  });

  const ownerBoardQuery = useQuery<Leaderboard>({
    key: isOwner && bootstrapReady && canOpenWorkbench ? `profile-owner-board:${authEpoch}` : null,
    fetcher: (signal) => reads.leaderboard(client, signal),
  });

  const ownerPointsQuery = useQuery<AccountPointsDetails>({
    key: isOwner && bootstrapReady && hasPointsDetail && selfMemberId
      ? `profile-owner-points:${authEpoch}:${selfMemberId}`
      : null,
    fetcher: async (signal) => {
      const data = await reads.mePoints(client, signal);
      if (data?.member_id !== selfMemberId) {
        throw new ApiError('积分会话已变更', { status: 403, path: paths.mePoints() });
      }
      return data;
    },
  });

  const serverMyProfileQuery = useQuery<ContributorProfileSettings>({
    key: isOwner && bootstrapReady && hasServerProfiles && selfMemberId
      ? `profile-my-settings:${authEpoch}:${selfMemberId}`
      : null,
    fetcher: (signal) => reads.myProfile(client, signal),
  });

  // Visitor read for another contributor's public profile (only when authorized & Host supports profiles).
  const canReadOtherProfile =
    !isOwner && Boolean(targetId) && bootstrapReady && canOpenWorkbench && hasServerProfiles;
  const publicProfileQuery = useQuery<PublicContributorProfile>({
    key: canReadOtherProfile ? `profile-public:${authEpoch}:${targetId}` : null,
    fetcher: (signal) => reads.contributorProfile(client, targetId!, signal),
  });

  const activeCustomization = useMemo(() => {
    if (hasServerProfiles && serverMyProfileQuery.data) {
      return customizationFromServer(serverMyProfileQuery.data);
    }
    return localDraft;
  }, [hasServerProfiles, serverMyProfileQuery.data, localDraft]);

  const ownerView = useMemo(() => {
    if (!isOwner || !selfMemberId) return null;
    return buildOwnerProfileView({
      memberId: selfMemberId,
      githubLogin: accountQuery.data?.login ?? bootstrap.github_username ?? null,
      roles: accountQuery.data?.roles ?? roles,
      customization: activeCustomization,
      account: accountQuery.data,
      board: ownerBoardQuery.data,
      points: ownerPointsQuery.data,
    });
  }, [
    isOwner,
    selfMemberId,
    accountQuery.data,
    bootstrap.github_username,
    roles,
    activeCustomization,
    ownerBoardQuery.data,
    ownerPointsQuery.data,
  ]);

  const shareUrl = useMemo(() => {
    const id = selfMemberId || targetId || '';
    const path = withBase(`/contributors/${encodeURIComponent(id)}`);
    return typeof location !== 'undefined' ? `${location.origin}${path}` : path;
  }, [selfMemberId, targetId]);

  const handleSave = useCallback(
    async (next: ProfileCustomization) => {
      if (!selfMemberId) return;
      setSaving(true);
      try {
        if (hasServerProfiles) {
          const saved = await commands.saveMyProfile(client, {
            display_name: next.displayName || null,
            bio: next.bio || null,
            public: next.isPublic,
            show_rank: next.showRank,
            show_trend: next.showTrend,
            featured_nodes: featuredNodesPayload(next.featuredKeys),
          });
          serverMyProfileQuery.mutate(saved);
          const synced = writeLocalProfile(selfMemberId, customizationFromServer(saved));
          setLocalDraft(synced);
          toast.show('个人主页资料已保存', { tone: 'success' });
        } else {
          const stored = writeLocalProfile(selfMemberId, next);
          setLocalDraft(stored);
          toast.show('个人主页资料已保存在本机浏览器', { tone: 'success' });
        }
      } catch (error) {
        toast.show(`保存失败：${errorMessage(error)}`, { tone: 'error' });
      } finally {
        setSaving(false);
      }
    },
    [selfMemberId, hasServerProfiles, client, serverMyProfileQuery, toast],
  );

  const handleExportHtml = useCallback(() => {
    if (!ownerView) return;
    try {
      const filename = downloadOfflineProfileHtml(ownerView);
      toast.show(`已导出离线页面：${filename}`, { tone: 'success' });
    } catch (error) {
      toast.show(`导出失败：${errorMessage(error)}`, { tone: 'error' });
    }
  }, [ownerView, toast]);

  if (!bootstrapReady) {
    return (
      <div className="profile-page">
        <div className="page-head">
          <h1>个人主页</h1>
        </div>
        <div className="card skeleton-card" aria-busy="true" />
      </div>
    );
  }

  // `/profile` requires signed-in bound member; `/contributors/:id` requires leaderboard/workbench access.
  const needsAuth =
    (!routeMemberId && (!connected || !selfMemberId)) ||
    (Boolean(routeMemberId) && !isOwner && !canOpenWorkbench) ||
    (publicProfileQuery.error instanceof ApiError && publicProfileQuery.error.unauthorized);

  if (needsAuth) {
    return (
      <div className="profile-page">
        <div className="page-head">
          <h1>{routeMemberId ? '贡献者主页' : '个人主页'}</h1>
        </div>
        <section className="card empty-state" role="status">
          <p>
            {githubUnbound
              ? `GitHub 已登录为 ${bootstrap.github_username}，绑定成员身份后即可编辑个人主页或查看贡献者主页。`
              : '请先登录 ProofMesh 成员账号后再查看贡献者主页。'}
          </p>
          <div className="actions">
            {githubUnbound ? (
              <Link className="button button-primary button-small" to="/account">
                完成加入团队
              </Link>
            ) : bootstrap.github_enabled ? (
              <a className="button button-primary button-small" href={paths.githubStart()}>
                使用 GitHub 登录
              </a>
            ) : (
              <Link className="button button-primary button-small" to="/account">
                令牌登录
              </Link>
            )}
            <Link className="button button-small button-quiet" to="/monitor?tab=leaderboard">
              返回排行榜
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // Owner route (`/profile` or `/contributors/<self>`)
  if (isOwner && ownerView) {
    const displayedView = visitorPreview ? applyVisitorVisibility(ownerView) : ownerView;
    return (
      <div className="profile-page">
        <div className="page-head">
          <h1>个人主页</h1>
          <div className="page-head-actions profile-head-actions">
            <Link className="button button-small button-quiet" to="/account">
              返回个人中心
            </Link>
            <Link className="button button-small button-quiet" to="/monitor?tab=leaderboard">
              排行榜
            </Link>
          </div>
        </div>

        <ProfileView
          profile={displayedView}
          canLinkProofs={canOpenWorkbench}
          isVisitorPreview={visitorPreview}
          onExportHtml={handleExportHtml}
        />

        <ProfileEditor
          memberId={ownerView.memberId}
          initial={activeCustomization}
          achievements={ownerView.achievements}
          hasServerProfiles={hasServerProfiles}
          shareUrl={shareUrl}
          saving={saving}
          visitorPreview={visitorPreview}
          onTogglePreview={() => setVisitorPreview((prev) => !prev)}
          onSave={handleSave}
          onExportHtml={handleExportHtml}
        />
      </div>
    );
  }

  // Visitor viewing another member (`/contributors/:memberId`)
  const isPrivateOrMissing =
    !hasServerProfiles ||
    (publicProfileQuery.error instanceof ApiError && publicProfileQuery.error.status === 404) ||
    (publicProfileQuery.data && publicProfileQuery.data.public !== true);

  if (isPrivateOrMissing) {
    return (
      <div className="profile-page">
        <div className="page-head">
          <h1>贡献者主页</h1>
        </div>
        <section className="card empty-state" role="status">
          <p>该成员未公开个人主页，无法查看其自定义资料与隐藏内容。</p>
          <div className="actions">
            <Link className="button button-small button-primary" to="/monitor?tab=leaderboard">
              返回排行榜
            </Link>
            {connected && selfMemberId ? (
              <Link className="button button-small button-quiet" to="/profile">
                管理我的个人主页
              </Link>
            ) : null}
          </div>
        </section>
      </div>
    );
  }

  if (publicProfileQuery.error && !publicProfileQuery.data) {
    return (
      <div className="profile-page">
        <div className="page-head">
          <h1>贡献者主页</h1>
        </div>
        <section className="card empty-state" role="alert">
          <p>暂时无法读取该贡献者主页：{errorMessage(publicProfileQuery.error)}</p>
          <div className="actions">
            <button
              type="button"
              className="button button-small"
              disabled={publicProfileQuery.loading}
              onClick={publicProfileQuery.refresh}
            >
              重试
            </button>
            <Link className="button button-small button-quiet" to="/monitor?tab=leaderboard">
              返回排行榜
            </Link>
          </div>
        </section>
      </div>
    );
  }

  if (!publicProfileQuery.data) {
    return (
      <div className="profile-page">
        <div className="page-head">
          <h1>贡献者主页</h1>
        </div>
        <div className="card skeleton-card" aria-busy="true" />
      </div>
    );
  }

  const publicView = buildPublicProfileView(publicProfileQuery.data);
  return (
    <div className="profile-page">
      <div className="page-head">
        <h1>贡献者主页</h1>
        <div className="page-head-actions profile-head-actions">
          <Link className="button button-small button-quiet" to="/monitor?tab=leaderboard">
            返回排行榜
          </Link>
        </div>
      </div>

      <ProfileView profile={publicView} canLinkProofs={canOpenWorkbench} />
    </div>
  );
}
