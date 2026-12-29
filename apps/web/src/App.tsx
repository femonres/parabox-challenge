import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ENGINE_RULES_VERSION,
  type HealthResponse,
  type LevelDefinition,
  type PublicProfile,
  type ReplayPayload,
} from '@parabox/shared';
import {
  createEditorDocument,
  createStarterTemplates,
  type EditorDocument,
  type GeneratedProceduralLevel,
} from '@parabox/level-editor';
import { getDefaultApiBaseUrl, ParaboxApiClient } from './api/paraboxApiClient';
import { isAudioMuted, toggleAudioMuted } from './audio/soundSynth';
import { CampaignView } from './components/CampaignView';
import { EditorView } from './components/EditorView';
import { HomeView } from './components/HomeView';
import { HubView, type AsyncAttemptLaunch } from './components/HubView';
import { MultiplayerView } from './components/MultiplayerView';
import {
  PlayView,
  type AsyncAttemptSession,
  type CampaignPlaySession,
  type PlaytestSession,
} from './components/PlayView';
import { ReplayView, type ReplayEntry } from './components/ReplayView';
import { ServerSettingsModal } from './components/ServerSettingsModal';
import {
  ALL_CAMPAIGN_LEVELS,
  CAMPAIGN_WORLDS,
  type CampaignLevelEntry,
} from './data/campaign';
import {
  loadCampaignProgress,
  recordCampaignSolve,
  saveCampaignProgress,
  type CampaignProgressState,
} from './data/campaignProgress';
import {
  clearPlayerSession,
  getOrCreateClientId,
  loadAuthToken,
  loadPlayerName,
  saveAuthToken,
  savePlayerName,
} from './data/playerPrefs';
import { SAMPLE_REPLAYS } from './data/sampleReplays';
import { useViewportMode } from './hooks/useViewportMode';
import { getDefaultMultiplayerUrl } from './multiplayer/colyseusClient';

export type AppView =
  | 'home'
  | 'play'
  | 'campaign'
  | 'editor'
  | 'replay'
  | 'hub'
  | 'multiplayer';

function readInitialJoinParam(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = new URLSearchParams(window.location.search).get('join')?.trim() ?? '';
    return raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function App() {
  const viewport = useViewportMode();

  const [initialJoinRoomId, setInitialJoinRoomId] = useState<string | null>(() =>
    readInitialJoinParam(),
  );
  const [activeView, setActiveView] = useState<AppView>(() =>
    readInitialJoinParam() ? 'multiplayer' : 'home',
  );
  const [audioMuted, setAudioMuted] = useState<boolean>(() => isAudioMuted());
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  const [playerName, setPlayerName] = useState<string>(() => loadPlayerName());
  const [clientId] = useState<string>(() => getOrCreateClientId());

  const [editorDoc, setEditorDoc] = useState<EditorDocument>(() => {
    const firstTemplate = createStarterTemplates()[0];
    return createEditorDocument(firstTemplate?.level);
  });
  const [verificationReplay, setVerificationReplay] = useState<ReplayPayload | null>(null);
  const [playtest, setPlaytest] = useState<PlaytestSession | null>(null);
  const playtestCounterRef = useRef<number>(0);

  const [campaignProgress, setCampaignProgress] = useState<CampaignProgressState>(() =>
    loadCampaignProgress(),
  );
  const [campaignSession, setCampaignSession] = useState<CampaignPlaySession | null>(null);
  const campaignCounterRef = useRef<number>(0);

  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => getDefaultApiBaseUrl());
  const [apiToken, setApiToken] = useState<string>(() => loadAuthToken());
  const [mpServerUrl, setMpServerUrl] = useState<string>(() => getDefaultMultiplayerUrl());
  const [isMultiplayerActiveMatch, setIsMultiplayerActiveMatch] = useState<boolean>(false);
  const [apiHealth, setApiHealth] = useState<HealthResponse | null>(null);
  const [apiProfile, setApiProfile] = useState<PublicProfile | null>(null);

  const apiClient = useMemo(
    () => new ParaboxApiClient({ baseUrl: apiBaseUrl, token: apiToken }),
    [apiBaseUrl, apiToken],
  );

  const [asyncAttempt, setAsyncAttempt] = useState<AsyncAttemptSession | null>(null);
  const asyncCounterRef = useRef<number>(0);

  const [recordedReplays, setRecordedReplays] = useState<ReplayEntry[]>([]);
  const [activeReplayId, setActiveReplayId] = useState<string | null>(
    SAMPLE_REPLAYS[0]?.id ?? null,
  );
  const replayCounterRef = useRef<number>(0);

  const handleToggleMute = useCallback(() => {
    setAudioMuted(toggleAudioMuted());
  }, []);

  const handlePlayerNameChange = useCallback((nextName: string) => {
    setPlayerName(nextName);
    savePlayerName(nextName);
  }, []);

  const handleTokenChange = useCallback((nextToken: string) => {
    setApiToken(nextToken);
    saveAuthToken(nextToken);
  }, []);

  const handleClearSession = useCallback(() => {
    clearPlayerSession();
    setApiToken('');
    setPlayerName('');
    setApiProfile(null);
  }, []);

  const handleNavigateHome = useCallback(() => {
    setActiveView('home');
  }, []);

  const handleClearInitialJoinRoomId = useCallback(() => {
    setInitialJoinRoomId(null);
  }, []);

  const handleDocumentChange = useCallback(
    (nextDoc: EditorDocument, invalidateReplay = true) => {
      setEditorDoc(nextDoc);
      if (invalidateReplay) {
        setVerificationReplay(null);
      }
    },
    [],
  );

  const handleLaunchPlaytest = useCallback((level: LevelDefinition) => {
    playtestCounterRef.current += 1;
    setAsyncAttempt(null);
    setCampaignSession(null);
    setPlaytest({ id: playtestCounterRef.current, level });
    setActiveView('play');
  }, []);

  const handleExitPlaytest = useCallback(() => {
    setPlaytest(null);
    setActiveView('editor');
  }, []);

  const handleClearPlaytest = useCallback(() => {
    setPlaytest(null);
  }, []);

  const handleLaunchAsyncLevel = useCallback((launch: AsyncAttemptLaunch) => {
    asyncCounterRef.current += 1;
    setPlaytest(null);
    setCampaignSession(null);
    setAsyncAttempt({ ...launch, id: asyncCounterRef.current });
    setActiveView('play');
  }, []);

  const handleExitAsyncAttempt = useCallback(() => {
    setAsyncAttempt(null);
    setActiveView('hub');
  }, []);

  const handleClearAsyncAttempt = useCallback(() => {
    setAsyncAttempt(null);
  }, []);

  const handlePlayCampaignLevel = useCallback((entry: CampaignLevelEntry) => {
    campaignCounterRef.current += 1;
    const world = CAMPAIGN_WORLDS.find((w) => w.id === entry.worldId);
    setPlaytest(null);
    setAsyncAttempt(null);
    setCampaignSession({
      id: campaignCounterRef.current,
      kind: 'campaign',
      campaignLevelId: entry.id,
      worldTitle: world?.title ?? `World ${entry.worldIndex}`,
      stageLabel: entry.stageLabel,
      parMoves: entry.parMoves,
      level: entry.level,
    });
    setActiveView('play');
  }, []);

  const handleContinueCampaign = useCallback(() => {
    const completedCount = Object.keys(campaignProgress.completed).length;
    if (completedCount > 0) {
      const nextUnsolved = ALL_CAMPAIGN_LEVELS.find(
        (lvl) => !campaignProgress.completed[lvl.id],
      );
      if (nextUnsolved) {
        handlePlayCampaignLevel(nextUnsolved);
        return;
      }
    }
    setActiveView('campaign');
  }, [campaignProgress.completed, handlePlayCampaignLevel]);

  const handlePlayProceduralLevel = useCallback((generated: GeneratedProceduralLevel) => {
    campaignCounterRef.current += 1;
    setPlaytest(null);
    setAsyncAttempt(null);
    setCampaignSession({
      id: campaignCounterRef.current,
      kind: 'procedural',
      worldTitle: `Infinite Procedural (${generated.difficulty})`,
      stageLabel: `Seed ${generated.seed}`,
      parMoves: generated.parMoves,
      level: generated.level,
    });
    setActiveView('play');
  }, []);

  const handleEditProceduralLevel = useCallback(
    (level: LevelDefinition, replay: ReplayPayload) => {
      setEditorDoc(createEditorDocument(level));
      setVerificationReplay(replay);
      setActiveView('editor');
    },
    [],
  );

  const handleExitCampaign = useCallback(() => {
    setCampaignSession(null);
    setActiveView('campaign');
  }, []);

  const handleClearCampaign = useCallback(() => {
    setCampaignSession(null);
  }, []);

  const handleCampaignSolved = useCallback(
    (campaignLevelId: string, moves: number, parMoves: number) => {
      setCampaignProgress((prev) => recordCampaignSolve(prev, campaignLevelId, moves, parMoves));
    },
    [],
  );

  const handleToggleUnlockAll = useCallback(() => {
    setCampaignProgress((prev) => {
      const next: CampaignProgressState = {
        ...prev,
        unlockAll: !prev.unlockAll,
      };
      saveCampaignProgress(next);
      return next;
    });
  }, []);

  const handlePlaytestSolved = useCallback(
    (_level: LevelDefinition, replay: ReplayPayload) => {
      setVerificationReplay(replay);
    },
    [],
  );

  const handleConnectionUpdated = useCallback(
    (nextHealth: HealthResponse | null, nextProfile: PublicProfile | null) => {
      setApiHealth(nextHealth);
      setApiProfile(nextProfile);
      if (nextProfile?.username) {
        setPlayerName(nextProfile.username);
        savePlayerName(nextProfile.username);
      }
    },
    [],
  );

  const handleOpenReplay = useCallback(
    (level: LevelDefinition, replay: ReplayPayload, label: string) => {
      replayCounterRef.current += 1;
      const id = `recorded-${replayCounterRef.current}`;
      const entry: ReplayEntry = {
        id,
        label,
        description: `Loaded replay for ${level.title}.`,
        level,
        replay,
      };
      setRecordedReplays((prev) => [entry, ...prev].slice(0, 12));
      setActiveReplayId(id);
      setActiveView('replay');
    },
    [],
  );

  const extraLevels = useMemo(
    () => [
      editorDoc.level,
      ...(playtest ? [playtest.level] : []),
      ...(asyncAttempt ? [asyncAttempt.definition] : []),
      ...(campaignSession ? [campaignSession.level] : []),
    ],
    [editorDoc.level, playtest, asyncAttempt, campaignSession],
  );

  const isGameViewActive =
    activeView === 'play' || (activeView === 'multiplayer' && isMultiplayerActiveMatch);
  const isTouchFocusActive = viewport.isTouchFocus && isGameViewActive;
  const displayName = playerName.trim() || apiProfile?.username || '';

  return (
    <div
      className={`app-shell ${isTouchFocusActive ? 'app-shell-touch-focus' : ''} ${
        isGameViewActive ? 'app-shell-play' : ''
      }`}
    >
      {!isTouchFocusActive ? (
        <header
          className={`app-header ${
            activeView === 'home' ? 'app-header-home' : 'app-header-compact'
          }`}
        >
          {activeView === 'home' ? (
            <div className="brand-block">
              <span className="brand-mark" aria-hidden="true">
                ▣
              </span>
              <div>
                <h1 className="brand-title">Parabox Challenge</h1>
                <p className="brand-subtitle">
                  Recursive Box Puzzles · Engine v{ENGINE_RULES_VERSION}
                </p>
              </div>
            </div>
          ) : (
            <div className="header-left-compact">
              <button
                type="button"
                className="btn btn-sm btn-outline nav-home-btn"
                data-testid="nav-home"
                onClick={handleNavigateHome}
              >
                ← Menu
              </button>
              <nav className="app-nav" aria-label="Workspace views">
                <button
                  type="button"
                  className={`nav-tab ${activeView === 'play' ? 'nav-tab-active' : ''}`}
                  data-testid="nav-play"
                  aria-current={activeView === 'play' ? 'page' : undefined}
                  onClick={() => setActiveView('play')}
                >
                  Play
                </button>
                <button
                  type="button"
                  className={`nav-tab ${activeView === 'campaign' ? 'nav-tab-active' : ''}`}
                  data-testid="nav-campaign"
                  aria-current={activeView === 'campaign' ? 'page' : undefined}
                  onClick={() => setActiveView('campaign')}
                >
                  Campaign
                </button>
                <button
                  type="button"
                  className={`nav-tab ${activeView === 'multiplayer' ? 'nav-tab-active' : ''}`}
                  data-testid="nav-multiplayer"
                  aria-current={activeView === 'multiplayer' ? 'page' : undefined}
                  onClick={() => setActiveView('multiplayer')}
                >
                  Live
                </button>
                <button
                  type="button"
                  className={`nav-tab ${activeView === 'hub' ? 'nav-tab-active' : ''}`}
                  data-testid="nav-hub"
                  aria-current={activeView === 'hub' ? 'page' : undefined}
                  onClick={() => setActiveView('hub')}
                >
                  Hub
                </button>
                <button
                  type="button"
                  className={`nav-tab ${activeView === 'editor' ? 'nav-tab-active' : ''}`}
                  data-testid="nav-editor"
                  aria-current={activeView === 'editor' ? 'page' : undefined}
                  onClick={() => setActiveView('editor')}
                >
                  Editor
                </button>
                <button
                  type="button"
                  className={`nav-tab ${activeView === 'replay' ? 'nav-tab-active' : ''}`}
                  data-testid="nav-replay"
                  aria-current={activeView === 'replay' ? 'page' : undefined}
                  onClick={() => setActiveView('replay')}
                >
                  Replays
                </button>
              </nav>
            </div>
          )}

          <div className="header-utilities">
            <button
              type="button"
              className="btn btn-sm btn-outline player-identity-btn"
              data-testid="player-identity-btn"
              aria-label={displayName ? `Player ${displayName}, edit settings` : 'Set player name'}
              onClick={() => setSettingsOpen(true)}
            >
              <span aria-hidden="true">👤</span>
              <span className="player-identity-label">
                {displayName ? `@${displayName}` : 'Set Name'}
              </span>
            </button>

            <button
              type="button"
              className={`btn btn-sm audio-mute-btn ${audioMuted ? 'btn-outline' : 'btn-secondary'}`}
              data-testid="audio-mute-btn"
              aria-pressed={audioMuted}
              aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
              onClick={handleToggleMute}
            >
              <span aria-hidden="true">{audioMuted ? '🔇' : '🔊'}</span>
              <span className="audio-mute-label">{audioMuted ? 'Muted' : 'Sound'}</span>
            </button>

            <button
              type="button"
              className="btn btn-sm btn-outline server-settings-btn"
              data-testid="server-settings-btn"
              aria-label="Open server and player settings"
              title="Server & Player Settings"
              onClick={() => setSettingsOpen(true)}
            >
              ⚙
            </button>
          </div>
        </header>
      ) : null}

      <main className="app-main">
        {activeView === 'home' ? (
          <HomeView
            playerName={displayName}
            campaignProgress={campaignProgress}
            onContinueCampaign={handleContinueCampaign}
            onOpenCampaignMap={() => setActiveView('campaign')}
            onOpenFreePlay={() => setActiveView('play')}
            onOpenMultiplayer={() => setActiveView('multiplayer')}
            onOpenHub={() => setActiveView('hub')}
            onOpenEditor={() => setActiveView('editor')}
            onOpenReplay={() => setActiveView('replay')}
          />
        ) : activeView === 'play' ? (
          <PlayView
            playtest={playtest}
            asyncAttempt={asyncAttempt}
            campaignSession={campaignSession}
            apiClient={apiClient}
            audioMuted={audioMuted}
            onToggleMute={handleToggleMute}
            onNavigateHome={handleNavigateHome}
            onExitPlaytest={handleExitPlaytest}
            onClearPlaytest={handleClearPlaytest}
            onExitAsyncAttempt={handleExitAsyncAttempt}
            onClearAsyncAttempt={handleClearAsyncAttempt}
            onExitCampaign={handleExitCampaign}
            onClearCampaign={handleClearCampaign}
            onCampaignSolved={handleCampaignSolved}
            onAdvanceCampaignLevel={handlePlayCampaignLevel}
            onPlaytestSolved={handlePlaytestSolved}
            onOpenReplay={handleOpenReplay}
          />
        ) : activeView === 'campaign' ? (
          <CampaignView
            progress={campaignProgress}
            onToggleUnlockAll={handleToggleUnlockAll}
            onPlayCampaignLevel={handlePlayCampaignLevel}
            onPlayProceduralLevel={handlePlayProceduralLevel}
            onEditProceduralLevel={handleEditProceduralLevel}
          />
        ) : activeView === 'editor' ? (
          <EditorView
            document={editorDoc}
            onDocumentChange={handleDocumentChange}
            verificationReplay={verificationReplay}
            onAttachVerificationReplay={setVerificationReplay}
            onClearVerificationReplay={() => setVerificationReplay(null)}
            onLaunchPlaytest={handleLaunchPlaytest}
            onOpenReplay={handleOpenReplay}
            apiClient={apiClient}
          />
        ) : activeView === 'replay' ? (
          <ReplayView
            recordedReplays={recordedReplays}
            activeReplayId={activeReplayId}
            onSelectReplayId={setActiveReplayId}
            extraLevels={extraLevels}
          />
        ) : activeView === 'hub' ? (
          <HubView
            apiBaseUrl={apiBaseUrl}
            apiToken={apiToken}
            apiClient={apiClient}
            health={apiHealth}
            profile={apiProfile}
            onApiBaseUrlChange={setApiBaseUrl}
            onApiTokenChange={handleTokenChange}
            onConnectionUpdated={handleConnectionUpdated}
            onLaunchAsyncLevel={handleLaunchAsyncLevel}
            onOpenReplay={handleOpenReplay}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <MultiplayerView
            serverUrl={mpServerUrl}
            token={apiToken}
            playerName={displayName}
            clientId={clientId}
            initialJoinRoomId={initialJoinRoomId}
            audioMuted={audioMuted}
            hideAdvancedInputs={settingsOpen}
            onServerUrlChange={setMpServerUrl}
            onTokenChange={handleTokenChange}
            onPlayerNameChange={handlePlayerNameChange}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleMute={handleToggleMute}
            onClearInitialJoinRoomId={handleClearInitialJoinRoomId}
            onActiveMatchChange={setIsMultiplayerActiveMatch}
          />
        )}
      </main>

      <ServerSettingsModal
        open={settingsOpen}
        playerName={playerName}
        clientId={clientId}
        apiBaseUrl={apiBaseUrl}
        mpServerUrl={mpServerUrl}
        token={apiToken}
        onPlayerNameChange={handlePlayerNameChange}
        onApiBaseUrlChange={setApiBaseUrl}
        onMpServerUrlChange={setMpServerUrl}
        onTokenChange={handleTokenChange}
        onClearSession={handleClearSession}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
