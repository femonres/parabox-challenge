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
import { HubView, type AsyncAttemptLaunch } from './components/HubView';
import { MultiplayerView } from './components/MultiplayerView';
import {
  PlayView,
  type AsyncAttemptSession,
  type CampaignPlaySession,
  type PlaytestSession,
} from './components/PlayView';
import { ReplayView, type ReplayEntry } from './components/ReplayView';
import { CAMPAIGN_WORLDS, type CampaignLevelEntry } from './data/campaign';
import {
  loadCampaignProgress,
  recordCampaignSolve,
  saveCampaignProgress,
  type CampaignProgressState,
} from './data/campaignProgress';
import { SAMPLE_REPLAYS } from './data/sampleReplays';
import { getDefaultMultiplayerUrl } from './multiplayer/colyseusClient';

export type AppView = 'play' | 'campaign' | 'editor' | 'replay' | 'hub' | 'multiplayer';

export function App() {
  const [activeView, setActiveView] = useState<AppView>('play');
  const [audioMuted, setAudioMuted] = useState<boolean>(() => isAudioMuted());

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
  const [apiToken, setApiToken] = useState<string>('');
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

  const compactGameShell =
    activeView === 'play' || (activeView === 'multiplayer' && isMultiplayerActiveMatch);

  return (
    <div className={`app-shell ${compactGameShell ? 'app-shell-play' : ''}`}>
      <header className={`app-header ${compactGameShell ? 'app-header-play' : ''}`}>
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true">
            ▣
          </span>
          <div>
            <h1 className="brand-title">Parabox Challenge</h1>
            <p className="brand-subtitle">
              Recursive Box Puzzle Studio · Engine v{ENGINE_RULES_VERSION}
            </p>
          </div>
        </div>

        <div className="header-controls">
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
              className={`nav-tab ${activeView === 'multiplayer' ? 'nav-tab-active' : ''}`}
              data-testid="nav-multiplayer"
              aria-current={activeView === 'multiplayer' ? 'page' : undefined}
              onClick={() => setActiveView('multiplayer')}
            >
              Live
            </button>
          </nav>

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
        </div>
      </header>

      <main className="app-main">
        {activeView === 'play' ? (
          <PlayView
            playtest={playtest}
            asyncAttempt={asyncAttempt}
            campaignSession={campaignSession}
            apiClient={apiClient}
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
            onApiTokenChange={setApiToken}
            onConnectionUpdated={handleConnectionUpdated}
            onLaunchAsyncLevel={handleLaunchAsyncLevel}
            onOpenReplay={handleOpenReplay}
          />
        ) : (
          <MultiplayerView
            serverUrl={mpServerUrl}
            token={apiToken}
            onServerUrlChange={setMpServerUrl}
            onTokenChange={setApiToken}
            onActiveMatchChange={setIsMultiplayerActiveMatch}
          />
        )}
      </main>
    </div>
  );
}
