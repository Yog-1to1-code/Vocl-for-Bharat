import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Headphones,
  LogIn,
  LogOut,
  Smartphone,
  User,
} from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { AutopsyScorecard } from './components/AutopsyScorecard';
import { DrillBrowser } from './components/DrillBrowser';
import { GradesView } from './components/GradesView';
import { GradingScreen } from './components/GradingScreen';
import { PocketCallScreen } from './components/PocketCallScreen';
import { ProblemBrief } from './components/ProblemBrief';
import { ProfileView } from './components/ProfileView';
import {
  APK_RELEASE_URL,
  endSession,
  fetchProblems,
  fetchQuota,
  startSession,
} from './lib/api';
import {
  consumeOAuthHashFromUrl,
  getStoredAuthUser,
  signOut as supabaseSignOut,
  type AuthUser,
} from './lib/supabaseAuth';
import { GeminiLiveClient } from './lib/geminiLive';
import {
  clearSavedSessions,
  computeDailyStreak,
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
  QuotaStatus,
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
  const [authUser, setAuthUser] = useState<AuthUser | null>(() =>
    getStoredAuthUser()
  );
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [activeRemainingSec, setActiveRemainingSec] = useState<number | null>(null);

  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sessionState, setSessionState] =
    useState<LiveSessionState>('connecting');
  const [timerStarted, setTimerStarted] = useState(false);
  const [liveCaption, setLiveCaption] = useState('');
  const [amplitude, setAmplitude] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);

  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);
  const [finalDurationSec, setFinalDurationSec] = useState(0);
  const [finalTranscript, setFinalTranscript] = useState<TranscriptTurn[]>([]);
  const [finalAudioUploaded, setFinalAudioUploaded] = useState(false);
  const [isNewPersonalBest, setIsNewPersonalBest] = useState(false);

  const sessionMetaRef = useRef<StartSessionResponse | null>(null);
  const liveClientRef = useRef<GeminiLiveClient | null>(null);

  const refreshQuota = useCallback(() => {
    void fetchQuota().then((q) => {
      if (q) setQuota(q);
    });
  }, []);

  useEffect(() => {
    let active = true;
    fetchProblems()
      .then((list) => {
        if (active) setProblems(list);
      })
      .finally(() => {
        if (active) setLoadingProblems(false);
      });

    void consumeOAuthHashFromUrl()
      .then((oauthUser) => {
        if (active && oauthUser) {
          setAuthUser(oauthUser);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) {
          void fetchQuota().then((q) => {
            if (active && q) setQuota(q);
          });
        }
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

  const { streakDays, completedToday } = useMemo(
    () => computeDailyStreak(savedSessions),
    [savedSessions]
  );

  const bestScoresByProblem = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of savedSessions) {
      const prev = map[s.problem.id];
      if (prev === undefined || s.scorecard.overallScore > prev) {
        map[s.problem.id] = s.scorecard.overallScore;
      }
    }
    return map;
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
    setIsNewPersonalBest(false);
    setScreen('autopsy');
  }, []);

  const handleStartSession = useCallback(async () => {
    if (!selectedProblem || starting) return;
    setStarting(true);
    setError(null);
    setMuted(false);
    setPaused(false);
    setTimerStarted(false);
    setLiveCaption('');
    setAmplitude(0);
    setSessionState('connecting');

    try {
      const sessionMeta = await startSession(selectedProblem.id);
      sessionMetaRef.current = sessionMeta;
      if (sessionMeta.quota) {
        setQuota(sessionMeta.quota);
        setActiveRemainingSec(
          sessionMeta.quota.isUnlimited
            ? null
            : (sessionMeta.quota.remainingSeconds ?? null)
        );
      } else {
        setActiveRemainingSec(null);
      }

      const client = new GeminiLiveClient(sessionMeta, {
        onStateChange: (next) => setSessionState(next),
        onAmplitude: (level) => setAmplitude(level),
        onFirstAiAudio: () => setTimerStarted(true),
        onCaptionUpdate: (caption) => setLiveCaption(caption),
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

      // 1. Synchronously cut off audio, close Gemini Live WebSocket, start background audio upload, and show Grading screen
      const client = liveClientRef.current;
      liveClientRef.current = null;

      setScreen('grading');

      try {
        const stopped = client
          ? client.stopAndStartUpload()
          : {
              transcript: [] as TranscriptTurn[],
              uploadPromise: Promise.resolve(false),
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

        let audioUploadDone = false;
        let audioUploadResult = false;
        void stopped.uploadPromise.then((ok) => {
          audioUploadDone = true;
          audioUploadResult = ok;
          if (ok) {
            setFinalAudioUploaded(true);
          }
        });

        // Fire POST /api/session/end concurrently — never block grading on the audio PUT upload
        const graded = await endSession({
          sessionId: sessionMeta.sessionId,
          problemId: selectedProblem.id,
          durationSec,
          transcript: stopped.transcript,
          audioUploaded: audioUploadDone ? audioUploadResult : true,
          clientTelemetry: stopped.telemetry,
        });

        const previousBest = bestScoresByProblem[selectedProblem.id];
        const beatPrevious =
          previousBest !== undefined && graded.overallScore > previousBest;

        const updatedHistory = saveCompletedSession({
          id: sessionMeta.sessionId,
          problem: selectedProblem,
          scorecard: graded,
          durationSec,
          completedAt: new Date().toISOString(),
          transcript: stopped.transcript,
          audioUploaded: audioUploadDone ? audioUploadResult : true,
        });
        setSavedSessions(updatedHistory);

        setFinalDurationSec(durationSec);
        setFinalTranscript(stopped.transcript);
        setFinalAudioUploaded(audioUploadDone ? audioUploadResult : false);
        setIsNewPersonalBest(beatPrevious);
        setScorecard(graded);
        setScreen('autopsy');
        refreshQuota();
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

  const handleAuthSuccess = useCallback(
    (user: AuthUser) => {
      setAuthUser(user);
      setShowAuthModal(false);
      refreshQuota();
    },
    [refreshQuota]
  );

  const handleSignOut = useCallback(async () => {
    await supabaseSignOut();
    setAuthUser(null);
    refreshQuota();
  }, [refreshQuota]);

  const handleSaveJudgeCode = useCallback(
    (code: string) => {
      setStoredJudgeCode(code);
      setJudgeCode(code.trim());
      refreshQuota();
    },
    [refreshQuota]
  );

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
        liveCaption={liveCaption}
        amplitude={amplitude}
        muted={muted}
        paused={paused}
        ending={ending}
        error={error}
        remainingSeconds={activeRemainingSec}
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
            <img
              src="/vocl-mark.svg"
              alt="Vocl"
              className="brand-mark-clean"
            />
            <span className="nav-brand-name">Vocl</span>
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
                <span className="sidebar-pill sidebar-pill-green">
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

        <div className="sidebar-footer">
          {authUser ? (
            <div className="sidebar-user-card">
              <div className="sidebar-user-meta">
                <span className="sidebar-user-email mono">{authUser.email}</span>
                <span className="sidebar-user-quota">
                  {quota?.isUnlimited
                    ? 'Unlimited'
                    : quota
                      ? `${Math.ceil((quota.remainingSeconds ?? 0) / 60)}m left today`
                      : 'Signed in'}
                </span>
              </div>
              <button
                type="button"
                className="sidebar-signout-icon"
                onClick={() => void handleSignOut()}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="sidebar-signin-btn"
              onClick={() => setShowAuthModal(true)}
            >
              <LogIn size={16} />
              <span>Sign In</span>
            </button>
          )}

          <a
            href={APK_RELEASE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="sidebar-app-btn"
          >
            <Smartphone size={17} className="sidebar-app-icon" />
            <div className="sidebar-app-copy">
              <strong>Test on App</strong>
              <span>Android Pocket Mode</span>
            </div>
          </a>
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
            <img
              src="/vocl-mark.svg"
              alt="Vocl"
              className="brand-mark-clean"
            />
            <span className="nav-brand-name">Vocl</span>
          </button>
          <a
            href={APK_RELEASE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mobile-app-link"
          >
            <Smartphone size={14} />
            <span>Test on App</span>
          </a>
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
            isPersonalBest={isNewPersonalBest}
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
            quota={quota}
            authUser={authUser}
            onOpenAuth={() => setShowAuthModal(true)}
            onSignOut={() => void handleSignOut()}
            onSaveJudgeCode={handleSaveJudgeCode}
            onClearHistory={handleClearHistory}
          />
        ) : (
          <DrillBrowser
            problems={problems}
            loading={loadingProblems}
            streakDays={streakDays}
            completedToday={completedToday}
            bestScores={bestScoresByProblem}
            quota={quota}
            onSelectProblem={handleSelectProblem}
          />
        )}
      </div>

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

      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onSuccess={handleAuthSuccess}
        />
      )}
    </div>
  );
}

export default App;
