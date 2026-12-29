import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  DailyChallengeResponse,
  FriendEntry,
  HealthResponse,
  LeaderboardEntry,
  LeaderboardScope,
  LevelDefinition,
  LevelSummary,
  PrivateChallengeDetailResponse,
  PublicProfile,
  ReplayPayload,
  StartAttemptResponse,
} from '@parabox/shared';
import { formatApiError, type ParaboxApiClient } from '../api/paraboxApiClient';
import { findCatalogLevel } from '../data/catalog';

export interface AsyncAttemptLaunch {
  readonly apiLevelId: string;
  readonly levelVersionId: string;
  readonly levelTitle: string;
  readonly definition: LevelDefinition;
  readonly attempt: StartAttemptResponse | null;
  readonly sourceLabel: string;
}

export interface HubViewProps {
  readonly apiBaseUrl: string;
  readonly apiToken: string;
  readonly apiClient: ParaboxApiClient;
  readonly health: HealthResponse | null;
  readonly profile: PublicProfile | null;
  readonly onApiBaseUrlChange: (value: string) => void;
  readonly onApiTokenChange: (value: string) => void;
  readonly onConnectionUpdated: (
    health: HealthResponse | null,
    profile: PublicProfile | null,
  ) => void;
  readonly onLaunchAsyncLevel: (launch: AsyncAttemptLaunch) => void;
  readonly onOpenReplay: (level: LevelDefinition, replay: ReplayPayload, label: string) => void;
  readonly onOpenSettings?: () => void;
}

type LeaderboardTarget =
  | { readonly kind: 'level'; readonly levelId: string; readonly title: string }
  | { readonly kind: 'daily'; readonly date: string; readonly levelId: string; readonly title: string };

interface StatusBanner {
  readonly tone: 'info' | 'success' | 'error';
  readonly text: string;
}

function formatDurationMs(durationMs: number): string {
  if (durationMs < 1000) {
    return `${durationMs} ms`;
  }
  return `${(durationMs / 1000).toFixed(2)} s`;
}

export function HubView({
  apiBaseUrl,
  apiToken,
  apiClient,
  health,
  profile,
  onApiBaseUrlChange,
  onApiTokenChange,
  onConnectionUpdated,
  onLaunchAsyncLevel,
  onOpenReplay,
  onOpenSettings,
}: HubViewProps) {
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [banner, setBanner] = useState<StatusBanner | null>(null);

  const [usernameDraft, setUsernameDraft] = useState(profile?.username ?? '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [daily, setDaily] = useState<DailyChallengeResponse | null>(null);
  const [levels, setLevels] = useState<ReadonlyArray<LevelSummary>>([]);
  const [levelsNextCursor, setLevelsNextCursor] = useState<string | null>(null);
  const [levelsHasMore, setLevelsHasMore] = useState(false);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);

  const [leaderboardTarget, setLeaderboardTarget] = useState<LeaderboardTarget | null>(null);
  const [leaderboardScope, setLeaderboardScope] = useState<LeaderboardScope>('global');
  const [leaderboardEntries, setLeaderboardEntries] = useState<ReadonlyArray<LeaderboardEntry>>([]);
  const [leaderboardNextCursor, setLeaderboardNextCursor] = useState<string | null>(null);
  const [leaderboardHasMore, setLeaderboardHasMore] = useState(false);
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);

  const [friends, setFriends] = useState<ReadonlyArray<FriendEntry>>([]);
  const [friendUsernameInput, setFriendUsernameInput] = useState('');
  const [isUpdatingFriends, setIsUpdatingFriends] = useState(false);

  const [selectedChallengeVersionId, setSelectedChallengeVersionId] = useState('');
  const [challengeCodeInput, setChallengeCodeInput] = useState('');
  const [challengeDetail, setChallengeDetail] = useState<PrivateChallengeDetailResponse | null>(
    null,
  );
  const [isUpdatingChallenge, setIsUpdatingChallenge] = useState(false);

  const levelDefinitionsRef = useRef<Map<string, LevelDefinition>>(new Map());

  useEffect(() => {
    setUsernameDraft(profile?.username ?? '');
  }, [profile?.username]);

  const challengeLevelOptions = useMemo(() => {
    const options: Array<{ readonly versionId: string; readonly label: string }> = [];
    const seen = new Set<string>();

    if (daily) {
      seen.add(daily.levelVersionId);
      options.push({
        versionId: daily.levelVersionId,
        label: `Daily (${daily.challengeDate}): ${daily.level.title}`,
      });
    }

    for (const lvl of levels) {
      if (lvl.publishedVersionId && !seen.has(lvl.publishedVersionId)) {
        seen.add(lvl.publishedVersionId);
        options.push({
          versionId: lvl.publishedVersionId,
          label: `${lvl.title} (${lvl.category})`,
        });
      }
    }
    return options;
  }, [daily, levels]);

  useEffect(() => {
    if (
      challengeLevelOptions.length > 0 &&
      !challengeLevelOptions.some((opt) => opt.versionId === selectedChallengeVersionId)
    ) {
      setSelectedChallengeVersionId(challengeLevelOptions[0]!.versionId);
    }
  }, [challengeLevelOptions, selectedChallengeVersionId]);

  const loadCatalogAndSocial = async (client: ParaboxApiClient) => {
    setIsLoadingCatalog(true);
    try {
      const [levelsRes, dailyRes, friendsRes] = await Promise.allSettled([
        client.listLevels({ limit: 20 }),
        client.getDailyChallenge(),
        client.hasToken() ? client.listFriends({ limit: 50 }) : Promise.resolve(null),
      ]);

      const warnings: string[] = [];

      if (levelsRes.status === 'fulfilled') {
        setLevels(levelsRes.value.items);
        setLevelsNextCursor(levelsRes.value.nextCursor);
        setLevelsHasMore(levelsRes.value.hasMore);
      } else {
        warnings.push(`Levels: ${formatApiError(levelsRes.reason)}`);
      }

      if (dailyRes.status === 'fulfilled') {
        setDaily(dailyRes.value);
      } else {
        setDaily(null);
      }

      if (friendsRes.status === 'fulfilled' && friendsRes.value !== null) {
        setFriends(friendsRes.value.items);
      } else if (friendsRes.status === 'rejected') {
        warnings.push(`Friends: ${formatApiError(friendsRes.reason)}`);
      }

      if (warnings.length > 0) {
        setBanner({ tone: 'error', text: warnings.join(' · ') });
      }
    } finally {
      setIsLoadingCatalog(false);
    }
  };

  const handleConnect = async () => {
    setIsConnecting(true);
    setConnectionError(null);
    setBanner(null);

    try {
      const nextHealth = await apiClient.getHealth();
      let nextProfile: PublicProfile | null = null;
      if (apiClient.hasToken()) {
        nextProfile = await apiClient.getMyProfile();
      }
      onConnectionUpdated(nextHealth, nextProfile);
      setBanner({
        tone: 'success',
        text: nextProfile
          ? `Connected to ${nextHealth.service} v${nextHealth.version} as @${nextProfile.username}.`
          : `Connected to ${nextHealth.service} v${nextHealth.version} (public read-only guest).`,
      });
      await loadCatalogAndSocial(apiClient);
    } catch (err) {
      const msg = formatApiError(err);
      setConnectionError(msg);
      onConnectionUpdated(null, null);
      setBanner({ tone: 'error', text: msg });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleRefresh = async () => {
    setBanner(null);
    await loadCatalogAndSocial(apiClient);
  };

  const handleSaveProfile = async () => {
    const trimmed = usernameDraft.trim();
    if (trimmed.length < 3) {
      setBanner({ tone: 'error', text: 'Username must be at least 3 characters.' });
      return;
    }
    setIsSavingProfile(true);
    setBanner(null);
    try {
      const updated = await apiClient.updateMyProfile({ username: trimmed });
      onConnectionUpdated(health, updated);
      setBanner({ tone: 'success', text: `Profile updated to @${updated.username}.` });
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleLoadMoreLevels = async () => {
    if (!levelsHasMore || !levelsNextCursor) {
      return;
    }
    setIsLoadingCatalog(true);
    setBanner(null);
    try {
      const page = await apiClient.listLevels({ cursor: levelsNextCursor, limit: 20 });
      setLevels((prev) => [...prev, ...page.items]);
      setLevelsNextCursor(page.nextCursor);
      setLevelsHasMore(page.hasMore);
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsLoadingCatalog(false);
    }
  };

  const fetchLeaderboard = async (
    target: LeaderboardTarget,
    scope: LeaderboardScope,
    cursor?: string,
  ) => {
    setIsLoadingLeaderboard(true);
    setBanner(null);
    try {
      const page =
        target.kind === 'daily'
          ? await apiClient.getDailyLeaderboard(target.date, {
              scope,
              ...(cursor !== undefined ? { cursor } : {}),
              limit: 20,
            })
          : await apiClient.getLevelLeaderboard(target.levelId, {
              scope,
              ...(cursor !== undefined ? { cursor } : {}),
              limit: 20,
            });

      setLeaderboardTarget(target);
      setLeaderboardEntries((prev) => (cursor !== undefined ? [...prev, ...page.items] : page.items));
      setLeaderboardNextCursor(page.nextCursor);
      setLeaderboardHasMore(page.hasMore);
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsLoadingLeaderboard(false);
    }
  };

  const handleScopeChange = async (nextScope: LeaderboardScope) => {
    setLeaderboardScope(nextScope);
    if (leaderboardTarget) {
      await fetchLeaderboard(leaderboardTarget, nextScope);
    }
  };

  const handlePlayRemoteLevel = async (
    apiLevelId: string,
    expectedVersionId: string | null,
    sourceLabel: string,
  ) => {
    setBanner(null);
    try {
      const detail = await apiClient.getLevelDetail(apiLevelId);
      levelDefinitionsRef.current.set(apiLevelId, detail.definition);
      const versionId = expectedVersionId ?? detail.versionId;

      let attempt: StartAttemptResponse | null = null;
      if (apiClient.hasToken()) {
        attempt = await apiClient.startAttempt(apiLevelId, {
          levelVersionId: versionId,
          mode: 'competitive',
        });
      }

      onLaunchAsyncLevel({
        apiLevelId,
        levelVersionId: versionId,
        levelTitle: detail.level.title,
        definition: detail.definition,
        attempt,
        sourceLabel,
      });
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    }
  };

  const handleWatchReplay = async (solutionId: string, username: string, apiLevelId?: string) => {
    setBanner(null);
    try {
      const replayRes = await apiClient.getSolutionReplay(solutionId);
      const targetApiLevelId = apiLevelId ?? leaderboardTarget?.levelId;
      let definition: LevelDefinition | undefined = targetApiLevelId
        ? levelDefinitionsRef.current.get(targetApiLevelId)
        : undefined;

      if (!definition && targetApiLevelId) {
        try {
          const detail = await apiClient.getLevelDetail(targetApiLevelId);
          definition = detail.definition;
          levelDefinitionsRef.current.set(targetApiLevelId, detail.definition);
        } catch {
          // Fallback to catalog lookup below if API level detail is unavailable
        }
      }

      if (!definition) {
        definition = findCatalogLevel(replayRes.replayPayload.levelId)?.level;
      }

      if (!definition) {
        setBanner({
          tone: 'error',
          text: `Could not load level definition for replay "${solutionId}".`,
        });
        return;
      }

      onOpenReplay(
        definition,
        replayRes.replayPayload,
        `API · @${username} (${replayRes.moveCount} moves, ${formatDurationMs(replayRes.durationMs)})`,
      );
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    }
  };

  const handleSendFriendRequest = async () => {
    const target = friendUsernameInput.trim();
    if (target.length < 3) {
      setBanner({ tone: 'error', text: 'Enter a valid username (min 3 characters).' });
      return;
    }
    setIsUpdatingFriends(true);
    setBanner(null);
    try {
      const created = await apiClient.sendFriendRequest(target);
      setFriends((prev) => [
        created,
        ...prev.filter((item) => item.friendshipId !== created.friendshipId),
      ]);
      setFriendUsernameInput('');
      setBanner({ tone: 'success', text: `Friend request sent to @${created.user.username}.` });
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsUpdatingFriends(false);
    }
  };

  const handleRespondFriend = async (
    friendshipId: string,
    action: 'accept' | 'decline' | 'block',
  ) => {
    setIsUpdatingFriends(true);
    setBanner(null);
    try {
      const updated = await apiClient.respondFriendRequest(friendshipId, action);
      setFriends((prev) =>
        prev.map((item) => (item.friendshipId === friendshipId ? updated : item)),
      );
      setBanner({
        tone: 'success',
        text: `Friend request ${action}ed (@${updated.user.username}).`,
      });
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsUpdatingFriends(false);
    }
  };

  const handleRemoveFriend = async (friendshipId: string) => {
    setIsUpdatingFriends(true);
    setBanner(null);
    try {
      await apiClient.removeFriend(friendshipId);
      setFriends((prev) => prev.filter((item) => item.friendshipId !== friendshipId));
      setBanner({ tone: 'info', text: 'Friendship removed.' });
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsUpdatingFriends(false);
    }
  };

  const handleCreateChallenge = async () => {
    const versionId = selectedChallengeVersionId.trim();
    if (!versionId) {
      setBanner({
        tone: 'error',
        text: 'Load published levels or daily challenge first to select a level version.',
      });
      return;
    }
    setIsUpdatingChallenge(true);
    setBanner(null);
    try {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const created = await apiClient.createPrivateChallenge({
        levelVersionId: versionId,
        expiresAt,
      });
      setChallengeCodeInput(created.inviteCode);
      const detail = await apiClient.getPrivateChallenge(created.inviteCode);
      setChallengeDetail(detail);
      setBanner({
        tone: 'success',
        text: `Private challenge created! Invite code: ${created.inviteCode}`,
      });
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsUpdatingChallenge(false);
    }
  };

  const handleJoinChallenge = async () => {
    const normalizedCode = challengeCodeInput.trim().toUpperCase();
    if (normalizedCode.length < 6) {
      setBanner({ tone: 'error', text: 'Enter an invite code (e.g. PBOX-ALPHA1).' });
      return;
    }
    setIsUpdatingChallenge(true);
    setBanner(null);
    try {
      const detail = await apiClient.joinPrivateChallenge(normalizedCode);
      setChallengeDetail(detail);
      setBanner({
        tone: 'success',
        text: `Joined private challenge ${detail.challenge.inviteCode} (${detail.level.title}).`,
      });
    } catch (err) {
      setBanner({ tone: 'error', text: formatApiError(err) });
    } finally {
      setIsUpdatingChallenge(false);
    }
  };

  const rankCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const entry of leaderboardEntries) {
      map.set(entry.rank, (map.get(entry.rank) ?? 0) + 1);
    }
    return map;
  }, [leaderboardEntries]);

  const connectionStatusText = isConnecting
    ? 'Connecting…'
    : connectionError
      ? `Error · ${connectionError}`
      : health
        ? `Connected · v${health.version} · ${profile ? `@${profile.username}` : 'Guest'}`
        : 'Offline (Local Mode)';

  const connectionStatusTone = connectionError
    ? 'status-badge-error'
    : health
      ? 'status-badge-solved'
      : 'status-badge-playing';

  return (
    <div className="view-grid view-grid-hub">
      <div className="primary-column">
        {banner ? (
          <div
            className={`banner banner-${banner.tone}`}
            role={banner.tone === 'error' ? 'alert' : 'status'}
          >
            {banner.text}
          </div>
        ) : null}

        <section className="panel">
          <div className="panel-header">
            <h2>API Connection &amp; Profile</h2>
            <div className="inline-actions">
              {onOpenSettings ? (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  data-testid="hub-open-settings-btn"
                  onClick={onOpenSettings}
                >
                  ⚙ Settings
                </button>
              ) : null}
              <span
                className={`status-badge ${connectionStatusTone}`}
                data-testid="hub-connection-status"
                role="status"
                aria-live="polite"
              >
                {connectionStatusText}
              </span>
            </div>
          </div>

          <div className="hub-connect-grid">
            <div className="field-group">
              <label className="field-label" htmlFor="hub-api-url">
                API Base URL
              </label>
              <input
                id="hub-api-url"
                type="url"
                className="text-input"
                data-testid="hub-api-url"
                value={apiBaseUrl}
                onChange={(e) => onApiBaseUrlChange(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="hub-jwt-input">
                Bearer JWT (Memory Only)
              </label>
              <input
                id="hub-jwt-input"
                type="password"
                className="text-input"
                data-testid="hub-jwt-input"
                placeholder="Paste Supabase JWT for ranked/social actions"
                value={apiToken}
                onChange={(e) => onApiTokenChange(e.target.value)}
              />
            </div>

            <div className="hub-connect-actions">
              <button
                type="button"
                className="btn btn-primary"
                data-testid="hub-connect-btn"
                disabled={isConnecting}
                onClick={() => void handleConnect()}
              >
                {isConnecting ? 'Connecting…' : 'Connect'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="hub-refresh-btn"
                disabled={isLoadingCatalog}
                onClick={() => void handleRefresh()}
              >
                ↻ Refresh
              </button>
            </div>
          </div>

          <div className="hub-profile-row">
            <div className="field-group field-group-grow">
              <label className="field-label" htmlFor="hub-profile-username">
                Profile Username
              </label>
              <input
                id="hub-profile-username"
                type="text"
                className="text-input"
                data-testid="hub-profile-username"
                placeholder="Connect with JWT to edit username"
                disabled={!apiClient.hasToken()}
                value={usernameDraft}
                onChange={(e) => setUsernameDraft(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="hub-profile-save-btn"
              disabled={!apiClient.hasToken() || isSavingProfile}
              onClick={() => void handleSaveProfile()}
            >
              {isSavingProfile ? 'Saving…' : 'Save Profile'}
            </button>
          </div>
        </section>

        <section className="panel" data-testid="hub-daily-card">
          <div className="panel-header">
            <h2>Daily Challenge</h2>
            {daily ? <span className="pill pill-accent">{daily.challengeDate}</span> : null}
          </div>

          {daily ? (
            <div className="hub-daily-body">
              <div>
                <h3>{daily.level.title}</h3>
                <p className="muted-copy">
                  by <strong>@{daily.level.authorUsername}</strong> · {daily.level.category} ·{' '}
                  {daily.level.solvabilityStatus}
                </p>
              </div>
              <div className="inline-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-testid="hub-play-daily-btn"
                  onClick={() =>
                    void handlePlayRemoteLevel(
                      daily.level.id,
                      daily.levelVersionId,
                      `Daily Challenge (${daily.challengeDate})`,
                    )
                  }
                >
                  ▶ Play Ranked Daily
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  data-testid="hub-daily-leaderboard-btn"
                  onClick={() =>
                    void fetchLeaderboard(
                      {
                        kind: 'daily',
                        date: daily.challengeDate,
                        levelId: daily.level.id,
                        title: `Daily ${daily.challengeDate} · ${daily.level.title}`,
                      },
                      leaderboardScope,
                    )
                  }
                >
                  Daily Leaderboard
                </button>
              </div>
            </div>
          ) : (
            <p className="muted-copy">
              No daily challenge loaded yet. Click <strong>Connect</strong> or{' '}
              <strong>Refresh</strong> to query <code>/challenges/daily/today</code>.
            </p>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Published Levels ({levels.length})</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-testid="hub-levels-next-btn"
              disabled={!levelsHasMore || !levelsNextCursor || isLoadingCatalog}
              onClick={() => void handleLoadMoreLevels()}
            >
              Load More →
            </button>
          </div>

          <div className="hub-list" data-testid="hub-levels-list" role="list">
            {levels.length === 0 ? (
              <p className="muted-copy">
                No published levels loaded. Click <strong>Connect</strong> or{' '}
                <strong>Refresh</strong> to browse the catalog.
              </p>
            ) : (
              levels.map((lvl) => (
                <div key={lvl.id} className="hub-list-item" role="listitem">
                  <div className="hub-item-info">
                    <strong>{lvl.title}</strong>
                    <div className="hub-item-meta">
                      <span>@{lvl.authorUsername}</span>
                      <span className="pill pill-subtle">{lvl.category}</span>
                      <span
                        className={`pill ${
                          lvl.solvabilityStatus === 'verified' ? 'pill-ok' : 'pill-muted'
                        }`}
                      >
                        {lvl.solvabilityStatus}
                      </span>
                      {lvl.competitiveEnabled ? (
                        <span className="pill pill-accent">Ranked</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="inline-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      data-testid={`hub-level-play-${lvl.id}`}
                      onClick={() =>
                        void handlePlayRemoteLevel(
                          lvl.id,
                          lvl.publishedVersionId,
                          `Ranked Level · ${lvl.title}`,
                        )
                      }
                    >
                      ▶ Play
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      data-testid={`hub-level-leaderboard-${lvl.id}`}
                      onClick={() =>
                        void fetchLeaderboard(
                          { kind: 'level', levelId: lvl.id, title: lvl.title },
                          leaderboardScope,
                        )
                      }
                    >
                      Leaderboard
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="panel" data-testid="hub-leaderboard-panel">
          <div className="panel-header">
            <div>
              <h2>Leaderboard (GR-10)</h2>
              <p className="muted-copy">
                {leaderboardTarget
                  ? `${leaderboardTarget.title} · sorted by moves ASC, server time ASC (shared ties)`
                  : 'Select a level or daily challenge leaderboard above.'}
              </p>
            </div>
            <div className="inline-actions">
              <select
                className="select-control select-compact"
                aria-label="Leaderboard scope"
                data-testid="hub-leaderboard-scope"
                value={leaderboardScope}
                onChange={(e) => void handleScopeChange(e.target.value as LeaderboardScope)}
              >
                <option value="global">Global</option>
                <option value="friends">Friends</option>
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="hub-leaderboard-next-btn"
                disabled={
                  !leaderboardTarget ||
                  !leaderboardHasMore ||
                  !leaderboardNextCursor ||
                  isLoadingLeaderboard
                }
                onClick={() => {
                  if (leaderboardTarget && leaderboardNextCursor) {
                    void fetchLeaderboard(
                      leaderboardTarget,
                      leaderboardScope,
                      leaderboardNextCursor,
                    );
                  }
                }}
              >
                Next Page →
              </button>
            </div>
          </div>

          <div className="hub-leaderboard-table-wrap">
            <table className="hub-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <th>Moves</th>
                  <th>Server Time</th>
                  <th>Replay</th>
                </tr>
              </thead>
              <tbody data-testid="hub-leaderboard-rows">
                {leaderboardEntries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted-copy">
                      {isLoadingLeaderboard
                        ? 'Loading leaderboard…'
                        : 'No leaderboard entries loaded.'}
                    </td>
                  </tr>
                ) : (
                  leaderboardEntries.map((entry) => {
                    const isTie = (rankCounts.get(entry.rank) ?? 0) > 1;
                    return (
                      <tr key={entry.solutionId}>
                        <td className="mono">
                          #{entry.rank}
                          {isTie ? ' (tie)' : ''}
                        </td>
                        <td>@{entry.username}</td>
                        <td className="mono">{entry.moveCount}</td>
                        <td className="mono">{formatDurationMs(entry.durationMs)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-accent btn-sm"
                            data-testid={`hub-watch-replay-${entry.solutionId}`}
                            onClick={() =>
                              void handleWatchReplay(
                                entry.solutionId,
                                entry.username,
                                leaderboardTarget?.levelId,
                              )
                            }
                          >
                            ▶ Watch Replay
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <aside className="side-column" aria-label="Friends and private challenges">
        <section className="panel">
          <div className="panel-header">
            <h2>Friends ({friends.length})</h2>
          </div>

          <div className="inline-form">
            <input
              type="text"
              className="text-input"
              aria-label="Friend username"
              placeholder="Username to add…"
              data-testid="hub-friend-username-input"
              value={friendUsernameInput}
              onChange={(e) => setFriendUsernameInput(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="hub-friend-send-btn"
              disabled={!apiClient.hasToken() || isUpdatingFriends}
              onClick={() => void handleSendFriendRequest()}
            >
              Send
            </button>
          </div>

          <div className="hub-list" data-testid="hub-friends-list" role="list">
            {friends.length === 0 ? (
              <p className="muted-copy">
                {apiClient.hasToken()
                  ? 'No friendships or pending requests yet.'
                  : 'Connect with a JWT to manage friends.'}
              </p>
            ) : (
              friends.map((entry) => (
                <div key={entry.friendshipId} className="hub-list-item" role="listitem">
                  <div className="hub-item-info">
                    <strong>@{entry.user.username}</strong>
                    <div className="hub-item-meta">
                      <span
                        className={`pill ${
                          entry.status === 'accepted' ? 'pill-ok' : 'pill-subtle'
                        }`}
                      >
                        {entry.status}
                      </span>
                      <span className="pill pill-muted">{entry.direction}</span>
                    </div>
                  </div>
                  <div className="inline-actions">
                    {entry.status === 'pending' && entry.direction === 'incoming' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          data-testid={`hub-friend-accept-${entry.friendshipId}`}
                          disabled={isUpdatingFriends}
                          onClick={() => void handleRespondFriend(entry.friendshipId, 'accept')}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          data-testid={`hub-friend-decline-${entry.friendshipId}`}
                          disabled={isUpdatingFriends}
                          onClick={() => void handleRespondFriend(entry.friendshipId, 'decline')}
                        >
                          Decline
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      data-testid={`hub-friend-remove-${entry.friendshipId}`}
                      disabled={isUpdatingFriends}
                      onClick={() => void handleRemoveFriend(entry.friendshipId)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Private Challenges</h2>
          </div>

          <div className="form-stack">
            <div className="field-group">
              <label className="field-label" htmlFor="hub-challenge-level-select">
                Level Version for New Challenge
              </label>
              <select
                id="hub-challenge-level-select"
                className="select-control"
                value={selectedChallengeVersionId}
                onChange={(e) => setSelectedChallengeVersionId(e.target.value)}
              >
                {challengeLevelOptions.length === 0 ? (
                  <option value="">Refresh levels first…</option>
                ) : (
                  challengeLevelOptions.map((opt) => (
                    <option key={opt.versionId} value={opt.versionId}>
                      {opt.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-testid="hub-challenge-create-btn"
              disabled={!apiClient.hasToken() || !selectedChallengeVersionId || isUpdatingChallenge}
              onClick={() => void handleCreateChallenge()}
            >
              + Create Private Challenge
            </button>

            <div className="inline-form">
              <input
                type="text"
                className="text-input mono"
                aria-label="Private challenge invite code"
                placeholder="PBOX-XXXXXX"
                data-testid="hub-challenge-code-input"
                value={challengeCodeInput}
                onChange={(e) => setChallengeCodeInput(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                data-testid="hub-challenge-join-btn"
                disabled={!apiClient.hasToken() || isUpdatingChallenge}
                onClick={() => void handleJoinChallenge()}
              >
                Join
              </button>
            </div>
          </div>

          <div className="challenge-detail-box" data-testid="hub-challenge-detail">
            {challengeDetail ? (
              <>
                <div className="panel-header">
                  <div>
                    <strong className="mono">{challengeDetail.challenge.inviteCode}</strong>
                    <p className="muted-copy">{challengeDetail.level.title}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      void handlePlayRemoteLevel(
                        challengeDetail.level.id,
                        challengeDetail.challenge.levelVersionId,
                        `Private Challenge ${challengeDetail.challenge.inviteCode}`,
                      )
                    }
                  >
                    ▶ Play
                  </button>
                </div>

                <ul className="checkpoint-list">
                  {challengeDetail.participants.map((p) => (
                    <li key={p.userId} className="checkpoint-item">
                      <span>@{p.username}</span>
                      <span className="mono">
                        {p.moveCount !== null && p.durationMs !== null
                          ? `${p.moveCount} moves · ${formatDurationMs(p.durationMs)}`
                          : 'Pending'}
                      </span>
                      {p.solutionId ? (
                        <button
                          type="button"
                          className="btn btn-accent btn-sm"
                          onClick={() =>
                            void handleWatchReplay(
                              p.solutionId!,
                              p.username,
                              challengeDetail.level.id,
                            )
                          }
                        >
                          Replay
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted-copy">
                Create a private challenge or enter an invite code to view participants and scores.
              </p>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}
