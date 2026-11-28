import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Download, Headphones, User } from 'lucide-react';
import { AutopsyScorecard } from './components/AutopsyScorecard';
import { DrillBrowser } from './components/DrillBrowser';
import { GradesView } from './components/GradesView';
import {
  GradingScreen,
  type GradingStepIndex,
} from './components/GradingScreen';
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
  TranscriptTurn,
} from './types';

type Tab = 'drills' | 'grades' | 'profile';
type Screen = 'tabs' | 'brief' | 'call' | 'grading' | 'autopsy';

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

  const [sessionState, setSessionState] =
    useState<LiveSessionState>('connecting');
  const [timerStarted, setTimerStarted] = useState(false);
  const [amplitude, setAmplitude] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);

  const [gradingStep, setGradingStep] = useState<GradingStepIndex>(0);

  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);
  const [finalDurationSec, setFinalDurationSec] = useState(0);
  const [finalTranscript, setFinalTranscript] = useState<TranscriptTurn[]>([]);
  const [finalAudioUploaded, setFinalAudioUploaded] = useState(false);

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
        liveClientRef.current.teardownImmediately();
        liveClientRef.current = null;
      }
    };
  }, []);

  const sidebarSummary = useMemo(() => {
    const count = savedSessions.length;
    const avg =
      count > 0
        ? Math.round(
            (savedSessions.reduce(
              (acc, s) => acc + s.scorecard.overallScore,
              0
            ) /
              count) *
              10
          ) / 10
        : null;
    const mins = Math.round(
      savedSessions.reduce((acc, s) => acc + s.durationSec, 0) / 60
    );
    return { count, avg, mins };
  }, [savedSessions]);

  const handleSelectProblem = useCallback((problem: Problem) => {
    setSelectedProblem(problem);
    setError(null);
    setScreen('brief');
  }, []);

  const handleOpenSavedSession = useCallback((record: SavedSessionRecord) => {
    setSelectedProblem(record.problem);
    setScorecard(record.scorecard);
    setFinalDurationSec(record.durationSec);
    setFinalTranscript(record.transcript ?? []);
    setFinalAudioUploaded(Boolean(record.audioUploaded));
    setScreen('autopsy');
  }, []);

  const handleStartSession = useCallback(async () => {
    if (!selectedProblem || starting) return;
    setStarting(true);
    setError(null);
    setMuted(false);
    setPaused(false);
    setTimerStarted(false);
    setAmplitude(0);
    setSessionState('connecting');

    try {
      const sessionMeta = await startSession(selectedProblem.id);
      sessionMetaRef.current = sessionMeta;

      const client = new GeminiLiveClient(sessionMeta, {
        onStateChange: (next) => setSessionState(next),
        onAmplitude: (level) => setAmplitude(level),
        onFirstAiAudio: () => setTimerStarted(true),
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

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      liveClientRef.current?.setPaused(next);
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

      // 1. Synchronously cut off audio, close Gemini Live WebSocket, stop mic, and show Grading screen
      const client = liveClientRef.current;
      liveClientRef.current = null;
      client?.teardownImmediately();

      setGradingStep(0);
      setScreen('grading');

      try {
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

        setGradingStep(1);
        const graded = await endSession({
          sessionId: sessionMeta.sessionId,
          problemId: selectedProblem.id,
          durationSec,
          transcript: result.transcript,
          audioUploaded: result.audioUploaded,
          clientTelemetry: result.telemetry,
        });

        setGradingStep(2);
        const updatedHistory = saveCompletedSession({
          id: sessionMeta.sessionId,
          problem: selectedProblem,
          scorecard: graded,
          durationSec,
          completedAt: new Date().toISOString(),
          transcript: result.transcript,
          audioUploaded: result.audioUploaded,
        });
        setSavedSessions(updatedHistory);

        setFinalDurationSec(durationSec);
        setFinalTranscript(result.transcript);
        setFinalAudioUploaded(result.audioUploaded);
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

  // Back button on Autopsy Scorecard always navigates to Grades tab
  const handleBackToGrades = useCallback(() => {
    setScorecard(null);
    setSelectedProblem(null);
    setError(null);
    setActiveTab('grades');
    setScreen('tabs');
  }, []);

  const handleRetryDrill = useCallback(() => {
    if (!selectedProblem) return;
    setScorecard(null);
    setError(null);
    setScreen('brief');
  }, [selectedProblem]);

  const handleNextDrill = useCallback(() => {
    if (problems.length === 0) {
      handleBackToGrades();
      return;
    }
    const idx = selectedProblem
      ? problems.findIndex((p) => p.id === selectedProblem.id)
      : -1;
    const nextProblem = problems[(idx + 1) % problems.length];
    setScorecard(null);
    setError(null);
    setSelectedProblem(nextProblem);
    setScreen('brief');
  }, [problems, selectedProblem, handleBackToGrades]);

  const handleSaveJudgeCode = useCallback((code: string) => {
    setStoredJudgeCode(code);
    setJudgeCode(code.trim());
  }, []);

  const handleClearHistory = useCallback(() => {
    clearSavedSessions();
    setSavedSessions([]);
  }, []);

  const navigateTab = useCallback((tab: Tab) => {
    setActiveTab(tab);
    setScreen('tabs');
    setError(null);
  }, []);

  if (screen === 'call' && selectedProblem) {
    return (
      <PocketCallScreen
        problem={selectedProblem}
        sessionState={sessionState}
        timerStarted={timerStarted}
        amplitude={amplitude}
        muted={muted}
        paused={paused}
        ending={ending}
        error={error}
        onToggleMute={handleToggleMute}
        onTogglePause={handleTogglePause}
        onAskHint={handleAskHint}
        onEndAndGrade={handleEndAndGrade}
      />
    );
  }

  if (screen === 'grading' && selectedProblem) {
    return (
      <GradingScreen
        problem={selectedProblem}
        step={gradingStep}
        error={error}
        onReturnToGrades={handleBackToGrades}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Desktop Fixed Left Sidebar (>= 1024px) */}
      <aside className="desktop-sidebar" aria-label="Primary navigation">
        <div className="sidebar-top">
          <button
            type="button"
            className="sidebar-brand"
            onClick={() => navigateTab('drills')}
          >
            <span className="brand-mark-sm">
              <img
                src="/vocl-icon.svg"
                alt="Vocl"
                className="brand-mark-img"
              />
            </span>
            <div>
              <span className="nav-brand-name">Vocl</span>
              <span className="sidebar-brand-tag mono">BUILD FOR BHARAT</span>
            </div>
          </button>

          <nav className="sidebar-nav" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={screen === 'tabs' && activeTab === 'drills'}
              className={`sidebar-nav-item ${
                screen === 'tabs' && activeTab === 'drills' ? 'active' : ''
              }`}
              onClick={() => navigateTab('drills')}
            >
              <Headphones size={18} />
              <span>Drills</span>
              <span className="sidebar-pill mono">{problems.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={screen === 'tabs' && activeTab === 'grades'}
              className={`sidebar-nav-item ${
                screen === 'tabs' && activeTab === 'grades' ? 'active' : ''
              }`}
              onClick={() => navigateTab('grades')}
            >
              <Award size={18} />
              <span>Grades</span>
              {savedSessions.length > 0 && (
                <span className="sidebar-pill sidebar-pill-green mono">
                  {savedSessions.length}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={screen === 'tabs' && activeTab === 'profile'}
              className={`sidebar-nav-item ${
                screen === 'tabs' && activeTab === 'profile' ? 'active' : ''
              }`}
              onClick={() => navigateTab('profile')}
            >
              <User size={18} />
              <span>Profile</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-summary-card">
          <span className="section-label mono">SESSION SUMMARY</span>
          <div className="sidebar-stats-row mono">
            <div>
              <strong>{sidebarSummary.count}</strong>
              <span>Drills</span>
            </div>
            <div>
              <strong className="tone-good">
                {sidebarSummary.avg !== null ? `${sidebarSummary.avg}` : '—'}
              </strong>
              <span>Avg /10</span>
            </div>
            <div>
              <strong>{sidebarSummary.mins}m</strong>
              <span>Spoken</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Top Brand Header (< 1024px, shown on tab views) */}
      {screen === 'tabs' && (
        <header className="mobile-top-header">
          <button
            type="button"
            className="nav-brand-btn"
            onClick={() => navigateTab('drills')}
          >
            <span className="brand-mark-sm">
              <img
                src="/vocl-icon.svg"
                alt="Vocl"
                className="brand-mark-img"
              />
            </span>
            <span className="nav-brand-name">Vocl</span>
          </button>
          <span className="pill-badge mono">
            <span className="live-dot" />
            VOICE READY
          </span>
        </header>
      )}

      {/* Main Content Area */}
      <div className={`app-main ${screen === 'tabs' ? 'has-mobile-nav' : ''}`}>
        {screen === 'autopsy' && selectedProblem && scorecard ? (
          <AutopsyScorecard
            problem={selectedProblem}
            scorecard={scorecard}
            durationSec={finalDurationSec}
            transcript={finalTranscript}
            audioUploaded={finalAudioUploaded}
            onBackToDrills={handleBackToGrades}
            onRetryDrill={handleRetryDrill}
            onNextDrill={handleNextDrill}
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
            onGoToDrills={() => navigateTab('drills')}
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

      {/* Floating Bottom-Right Android APK Capsule (hidden during live call & grading) */}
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

      {/* Mobile Bottom 3-Tab Navigation Bar (< 1024px) */}
      {screen === 'tabs' && (
        <nav className="mobile-bottom-nav" aria-label="Bottom navigation">
          <button
            type="button"
            className={`mob-tab ${activeTab === 'drills' ? 'active' : ''}`}
            onClick={() => navigateTab('drills')}
          >
            <Headphones size={20} />
            <span className="mob-tab-dot" />
            <span>Drills</span>
          </button>
          <button
            type="button"
            className={`mob-tab ${activeTab === 'grades' ? 'active' : ''}`}
            onClick={() => navigateTab('grades')}
          >
            <Award size={20} />
            <span className="mob-tab-dot" />
            <span>Grades</span>
          </button>
          <button
            type="button"
            className={`mob-tab ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => navigateTab('profile')}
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
