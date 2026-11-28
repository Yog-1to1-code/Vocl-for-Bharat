import { useCallback, useEffect, useRef, useState } from 'react';
import { Award, Download, Headphones, User } from 'lucide-react';
import { AutopsyScorecard } from './components/AutopsyScorecard';
import { DrillBrowser } from './components/DrillBrowser';
import { GradesView } from './components/GradesView';
import { PocketCallScreen } from './components/PocketCallScreen';
import { ProblemBrief } from './components/ProblemBrief';
import { ProfileView } from './components/ProfileView';
import {
  APK_RELEASE_URL,
  endSession,
  fetchProblems,
  startSession,
} from './lib/api';
import { GeminiLiveClient } from './lib/geminiLive';
import {
  clearSavedSessions,
  getStoredJudgeCode,
  loadSavedSessions,
  saveCompletedSession,
  setStoredJudgeCode,
  type SavedSessionRecord,
} from './lib/storage';
import type {
  AutopsyScorecard as ScorecardData,
  LiveSessionState,
  Problem,
  StartSessionResponse,
} from './types';

type Tab = 'drills' | 'grades' | 'profile';
type Screen = 'tabs' | 'brief' | 'call' | 'autopsy';

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('drills');
  const [screen, setScreen] = useState<Screen>('tabs');

  const [problems, setProblems] = useState<Problem[]>([]);
  const [loadingProblems, setLoadingProblems] = useState(true);
  const [selectedProblem, setSelectedProblem] = useState<Problem | null>(null);

  const [savedSessions, setSavedSessions] = useState<SavedSessionRecord[]>(() =>
    loadSavedSessions()
  );
  const [judgeCode, setJudgeCode] = useState<string>(() => getStoredJudgeCode());

  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sessionState, setSessionState] = useState<LiveSessionState>('connecting');
  const [amplitude, setAmplitude] = useState(0);
  const [muted, setMuted] = useState(false);

  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);
  const [finalDurationSec, setFinalDurationSec] = useState(0);

  const sessionMetaRef = useRef<StartSessionResponse | null>(null);
  const liveClientRef = useRef<GeminiLiveClient | null>(null);

  useEffect(() => {
    let active = true;
    fetchProblems()
      .then((list) => {
        if (active) setProblems(list);
      })
      .finally(() => {
        if (active) setLoadingProblems(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (liveClientRef.current) {
        void liveClientRef.current.stopAndUpload();
        liveClientRef.current = null;
      }
    };
  }, []);

  const handleSelectProblem = useCallback((problem: Problem) => {
    setSelectedProblem(problem);
    setError(null);
    setScreen('brief');
  }, []);

  const handleOpenSavedSession = useCallback((record: SavedSessionRecord) => {
    setSelectedProblem(record.problem);
    setScorecard(record.scorecard);
    setFinalDurationSec(record.durationSec);
    setScreen('autopsy');
  }, []);

  const handleStartSession = useCallback(async () => {
    if (!selectedProblem || starting) return;
    setStarting(true);
    setError(null);
    setMuted(false);
    setAmplitude(0);
    setSessionState('connecting');

    try {
      const sessionMeta = await startSession(selectedProblem.id);
      sessionMetaRef.current = sessionMeta;

      const client = new GeminiLiveClient(sessionMeta, {
        onStateChange: (next) => setSessionState(next),
        onAmplitude: (level) => setAmplitude(level),
        onError: (msg) => setError(msg),
      });
      liveClientRef.current = client;

      setScreen('call');
      await client.connect();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to start live voice session.';
      setError(message);
      if (liveClientRef.current) {
        await liveClientRef.current.stopAndUpload();
        liveClientRef.current = null;
      }
      setScreen('brief');
    } finally {
      setStarting(false);
    }
  }, [selectedProblem, starting]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      liveClientRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleAskHint = useCallback(() => {
    liveClientRef.current?.requestHint();
  }, []);

  const handleEndAndGrade = useCallback(
    async (durationSec: number) => {
      if (ending || !selectedProblem) return;
      setEnding(true);
      setError(null);

      try {
        const client = liveClientRef.current;
        liveClientRef.current = null;

        const result = client
          ? await client.stopAndUpload()
          : {
              transcript: [],
              audioUploaded: false,
              telemetry: {
                connectLatencyMs: 0,
                bargeInCount: 0,
                toolCallCount: 0,
                hintsTriggered: 0,
                audioChunksSent: 0,
                audioChunksReceived: 0,
              },
            };

        const sessionMeta = sessionMetaRef.current;
        if (!sessionMeta) {
          throw new Error('Missing session metadata');
        }

        const graded = await endSession({
          sessionId: sessionMeta.sessionId,
          problemId: selectedProblem.id,
          durationSec,
          transcript: result.transcript,
          audioUploaded: result.audioUploaded,
          clientTelemetry: result.telemetry,
        });

        const updatedHistory = saveCompletedSession({
          id: sessionMeta.sessionId,
          problem: selectedProblem,
          scorecard: graded,
          durationSec,
          completedAt: new Date().toISOString(),
        });
        setSavedSessions(updatedHistory);

        setFinalDurationSec(durationSec);
        setScorecard(graded);
        setScreen('autopsy');
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to grade session.'
        );
      } finally {
        setEnding(false);
      }
    },
    [ending, selectedProblem]
  );

  const handleBackToDrills = useCallback(() => {
    setScorecard(null);
    setSelectedProblem(null);
    setError(null);
    setActiveTab('drills');
    setScreen('tabs');
  }, []);

  const handleSaveJudgeCode = useCallback((code: string) => {
    setStoredJudgeCode(code);
    setJudgeCode(code.trim());
  }, []);

  const handleClearHistory = useCallback(() => {
    clearSavedSessions();
    setSavedSessions([]);
  }, []);

  if (screen === 'call' && selectedProblem) {
    return (
      <PocketCallScreen
        problem={selectedProblem}
        sessionState={sessionState}
        amplitude={amplitude}
        muted={muted}
        ending={ending}
        error={error}
        onToggleMute={handleToggleMute}
        onAskHint={handleAskHint}
        onEndAndGrade={handleEndAndGrade}
      />
    );
  }

  return (
    <div className="app-frame">
      {screen === 'tabs' && (
        <nav className="desktop-topbar" aria-label="Primary navigation">
          <div className="desktop-topbar-inner">
            <button
              type="button"
              className="nav-brand-btn"
              onClick={() => setActiveTab('drills')}
            >
              <span className="brand-mark-sm">
                <img
                  src="/vocl-mark.svg"
                  alt="Vocl"
                  className="brand-mark-img"
                />
              </span>
              <span className="nav-brand-name">Vocl</span>
            </button>

            <div className="desktop-segmented" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'drills'}
                className={`seg-btn ${activeTab === 'drills' ? 'active' : ''}`}
                onClick={() => setActiveTab('drills')}
              >
                <Headphones size={15} />
                Drills
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'grades'}
                className={`seg-btn ${activeTab === 'grades' ? 'active' : ''}`}
                onClick={() => setActiveTab('grades')}
              >
                <Award size={15} />
                Grades
                {savedSessions.length > 0 && (
                  <span className="seg-count mono">{savedSessions.length}</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'profile'}
                className={`seg-btn ${activeTab === 'profile' ? 'active' : ''}`}
                onClick={() => setActiveTab('profile')}
              >
                <User size={15} />
                Profile
              </button>
            </div>
          </div>
        </nav>
      )}

      <div className={screen === 'tabs' ? 'tab-body-pad' : ''}>
        {screen === 'autopsy' && selectedProblem && scorecard ? (
          <AutopsyScorecard
            problem={selectedProblem}
            scorecard={scorecard}
            durationSec={finalDurationSec}
            onTryAnother={handleBackToDrills}
          />
        ) : screen === 'brief' && selectedProblem ? (
          <ProblemBrief
            problem={selectedProblem}
            starting={starting}
            error={error}
            onBack={() => {
              setError(null);
              setScreen('tabs');
            }}
            onStart={handleStartSession}
          />
        ) : activeTab === 'grades' ? (
          <GradesView
            sessions={savedSessions}
            onOpenSession={handleOpenSavedSession}
            onGoToDrills={() => setActiveTab('drills')}
          />
        ) : activeTab === 'profile' ? (
          <ProfileView
            sessions={savedSessions}
            judgeCode={judgeCode}
            onSaveJudgeCode={handleSaveJudgeCode}
            onClearHistory={handleClearHistory}
          />
        ) : (
          <DrillBrowser
            problems={problems}
            loading={loadingProblems}
            onSelectProblem={handleSelectProblem}
          />
        )}
      </div>

      {/* Floating Bottom-Right Android APK Capsule (hidden during live call) */}
      <a
        href={APK_RELEASE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={`floating-apk-pill ${screen === 'tabs' ? 'above-mobile-nav' : ''}`}
        aria-label="Download Hackathon Android APK for locked-screen Pocket Mode"
      >
        <Download size={14} className="floating-apk-icon" />
        <span>Get Android APK</span>
      </a>

      {/* Mobile Bottom 3-Tab Navigation Bar */}
      {screen === 'tabs' && (
        <nav className="mobile-bottom-nav" aria-label="Bottom navigation">
          <button
            type="button"
            className={`mob-tab ${activeTab === 'drills' ? 'active' : ''}`}
            onClick={() => setActiveTab('drills')}
          >
            <Headphones size={20} />
            <span className="mob-tab-dot" />
            <span>Drills</span>
          </button>
          <button
            type="button"
            className={`mob-tab ${activeTab === 'grades' ? 'active' : ''}`}
            onClick={() => setActiveTab('grades')}
          >
            <Award size={20} />
            <span className="mob-tab-dot" />
            <span>Grades</span>
          </button>
          <button
            type="button"
            className={`mob-tab ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => setActiveTab('profile')}
          >
            <User size={20} />
            <span className="mob-tab-dot" />
            <span>Profile</span>
          </button>
        </nav>
      )}
    </div>
  );
}

export default App;
