import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ENGINE_RULES_VERSION,
  type LevelDefinition,
  type ReplayPayload,
} from '@parabox/shared';
import {
  createEditorDocument,
  createStarterTemplates,
  type EditorDocument,
} from '@parabox/level-editor';
import { EditorView } from './components/EditorView';
import { PlayView, type PlaytestSession } from './components/PlayView';
import { ReplayView, type ReplayEntry } from './components/ReplayView';
import { SAMPLE_REPLAYS } from './data/sampleReplays';

export type AppView = 'play' | 'editor' | 'replay';

export function App() {
  const [activeView, setActiveView] = useState<AppView>('play');
  const [editorDoc, setEditorDoc] = useState<EditorDocument>(() => {
    const firstTemplate = createStarterTemplates()[0];
    return createEditorDocument(firstTemplate?.level);
  });
  const [verificationReplay, setVerificationReplay] = useState<ReplayPayload | null>(null);
  const [playtest, setPlaytest] = useState<PlaytestSession | null>(null);
  const playtestCounterRef = useRef<number>(0);

  const [recordedReplays, setRecordedReplays] = useState<ReplayEntry[]>([]);
  const [activeReplayId, setActiveReplayId] = useState<string | null>(
    SAMPLE_REPLAYS[0]?.id ?? null,
  );
  const replayCounterRef = useRef<number>(0);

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

  const handlePlaytestSolved = useCallback(
    (_level: LevelDefinition, replay: ReplayPayload) => {
      setVerificationReplay(replay);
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
        description: `Recorded locally for ${level.title}.`,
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
    () => [editorDoc.level, ...(playtest ? [playtest.level] : [])],
    [editorDoc.level, playtest],
  );

  return (
    <div className="app-shell">
      <header className="app-header">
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
      </header>

      <main className="app-main">
        {activeView === 'play' ? (
          <PlayView
            playtest={playtest}
            onExitPlaytest={handleExitPlaytest}
            onClearPlaytest={handleClearPlaytest}
            onPlaytestSolved={handlePlaytestSolved}
            onOpenReplay={handleOpenReplay}
          />
        ) : activeView === 'editor' ? (
          <EditorView
            document={editorDoc}
            onDocumentChange={handleDocumentChange}
            verificationReplay={verificationReplay}
            onClearVerificationReplay={() => setVerificationReplay(null)}
            onLaunchPlaytest={handleLaunchPlaytest}
            onOpenReplay={handleOpenReplay}
          />
        ) : (
          <ReplayView
            recordedReplays={recordedReplays}
            activeReplayId={activeReplayId}
            onSelectReplayId={setActiveReplayId}
            extraLevels={extraLevels}
          />
        )}
      </main>
    </div>
  );
}
